/* 管理端：上传、报告库多选、生成一次性分享、分享记录 */
(function () {
  var esc = window.rsEscape;
  var fmt = window.rsFmt;

  var state = {
    tab: 'upload',
    meta: null,
    reports: [],
    selected: new Set(),
    shares: [],
    files: [],
    hours: 72,
    keyword: '',
  };

  var el = {};
  [
    'userName', 'logoutBtn', 'tabs', 'tab-upload', 'tab-reports', 'tab-shares',
    'uploadForm', 'title', 'customer', 'reportDate', 'category', 'remark',
    'dropzone', 'fileInput', 'pickedList', 'uploadBtn', 'progress', 'progressText',
    'limitHint', 'dzSub', 'searchInput', 'refreshBtn', 'reportList', 'reportEmpty', 'emptyText',
    'actionBar', 'selCount', 'createShareBtn',
    'shareMask', 'maskCount', 'shareTitle', 'expireChips', 'shareNote', 'shareCancel', 'shareConfirm',
    'resultMask', 'resultLink', 'copyLinkBtn', 'resultClose', 'openLinkBtn',
    'shareList', 'shareEmpty',
  ].forEach(function (id) { el[id] = document.getElementById(id); });

  if (!rsApi.requireLogin()) return;

  var user = rsApi.user() || {};
  el.userName.textContent = user.display_name || user.username || '';
  el.reportDate.value = fmt.today();

  /* ---------------- 基础 ---------------- */

  function showToast(msg) { rsToast(msg); }

  function buildShareUrl(key) {
    var url = new URL('share.html', location.href);
    url.search = '?key=' + encodeURIComponent(key);
    url.hash = '';
    return url.href;
  }

  function shareLinkOf(share) {
    return share.link || buildShareUrl(share.key);
  }

  function copy(text, tip) {
    rsCopy(text)
      .then(function () { showToast(tip || '已复制'); })
      .catch(function () { showToast('复制失败，请长按链接手动复制'); });
  }

  /* ---------------- 标签切换 ---------------- */

  el.tabs.addEventListener('click', function (event) {
    var btn = event.target.closest('button[data-tab]');
    if (!btn) return;
    switchTab(btn.dataset.tab);
  });

  function switchTab(tab) {
    state.tab = tab;
    Array.prototype.forEach.call(el.tabs.children, function (btn) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    el['tab-upload'].classList.toggle('hidden', tab !== 'upload');
    el['tab-reports'].classList.toggle('hidden', tab !== 'reports');
    el['tab-shares'].classList.toggle('hidden', tab !== 'shares');
    el.actionBar.classList.toggle('show', tab === 'reports' && state.selected.size > 0);
    if (tab === 'reports') loadReports();
    if (tab === 'shares') loadShares();
  }

  /* ---------------- 后端元信息 ---------------- */

  rsApi.request('/api/meta', { auth: false })
    .then(function (meta) {
      state.meta = meta;
      if (meta.max_file_mb) {
        el.limitHint.textContent = '支持 ' + (meta.allowed_ext || []).join(' / ').toUpperCase() +
          '，单个文件不超过 ' + meta.max_file_mb + 'MB，单份最多 ' + meta.max_files + ' 个文件';
        el.dzSub.textContent = '单个 ≤ ' + meta.max_file_mb + 'MB，单次合计 ≤ ' + meta.max_total_mb + 'MB';
      }
      if (meta.public_name) {
        document.title = '报告管理 · ' + meta.public_name;
      }
      var preset = Number(meta.share_expire_hours || 72);
      var chip = el.expireChips.querySelector('[data-hours="' + preset + '"]');
      if (chip) {
        Array.prototype.forEach.call(el.expireChips.children, function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        state.hours = preset;
      }
    })
    .catch(function () { /* meta 拿不到不影响主流程 */ });

  /* ---------------- 选择文件 ---------------- */

  el.dropzone.addEventListener('click', function () { el.fileInput.click(); });

  el.fileInput.addEventListener('change', function () {
    var allowed = (state.meta && state.meta.allowed_ext) || ['pdf', 'jpg', 'jpeg', 'png', 'webp'];
    var maxMb = (state.meta && state.meta.max_file_mb) || 30;
    var maxFiles = (state.meta && state.meta.max_files) || 12;

    Array.prototype.forEach.call(el.fileInput.files, function (file) {
      var ext = (file.name.split('.').pop() || '').toLowerCase();
      if (allowed.indexOf(ext) === -1) {
        showToast('不支持的格式：' + file.name);
        return;
      }
      if (file.size > maxMb * 1024 * 1024) {
        showToast(file.name + ' 超过 ' + maxMb + 'MB');
        return;
      }
      if (state.files.length >= maxFiles) {
        showToast('一份报告最多 ' + maxFiles + ' 个文件');
        return;
      }
      var dup = state.files.some(function (f) { return f.name === file.name && f.size === file.size; });
      if (!dup) state.files.push(file);
    });
    el.fileInput.value = '';
    renderPicked();
  });

  function renderPicked() {
    el.pickedList.innerHTML = state.files.map(function (f, index) {
      return '<li>' +
        '<span class="ext" style="font-size:10px;font-weight:700;color:#2563eb;background:#eaf0ff;border-radius:5px;padding:3px 6px">' +
        esc(fmt.ext(f.name)) + '</span>' +
        '<span class="fname">' + esc(f.name) + '</span>' +
        '<span class="fsize">' + fmt.bytes(f.size) + '</span>' +
        '<button class="del" type="button" data-index="' + index + '">移除</button>' +
        '</li>';
    }).join('');
  }

  el.pickedList.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-index]');
    if (!btn) return;
    state.files.splice(Number(btn.dataset.index), 1);
    renderPicked();
  });

  /* ---------------- 上传 ---------------- */

  el.uploadForm.addEventListener('submit', function (event) {
    event.preventDefault();
    var title = el.title.value.trim();
    if (!title) { showToast('请填写报告名称'); el.title.focus(); return; }
    if (!state.files.length) { showToast('请先选择报告文件'); return; }

    var form = new FormData();
    form.append('title', title);
    form.append('customer_name', el.customer.value.trim());
    form.append('report_date', el.reportDate.value || '');
    form.append('category', el.category.value.trim());
    form.append('remark', el.remark.value.trim());
    state.files.forEach(function (file) { form.append('files', file, file.name); });

    el.uploadBtn.disabled = true;
    el.uploadBtn.textContent = '上传中…';
    el.progress.classList.add('on');
    el.progressText.classList.remove('hidden');
    el.progressText.textContent = '正在上传 0%';

    rsApi.upload('/api/reports', form, function (ratio) {
      var pct = Math.round(ratio * 100);
      el.progress.querySelector('i').style.width = pct + '%';
      el.progressText.textContent = ratio >= 0.999 ? '服务器保存中…' : '正在上传 ' + pct + '%';
    })
      .then(function (report) {
        showToast('已上传：' + (report.title || title));
        state.files = [];
        renderPicked();
        el.uploadForm.reset();
        el.reportDate.value = fmt.today();
        el.title.value = '';
        el.progress.querySelector('i').style.width = '0%';
        el.progress.classList.remove('on');
        el.progressText.classList.add('hidden');
        switchTab('reports');
      })
      .catch(function (err) {
        showToast(err.message || '上传失败');
        el.progress.classList.remove('on');
        el.progressText.classList.add('hidden');
      })
      .then(function () {
        el.uploadBtn.disabled = false;
        el.uploadBtn.textContent = '上传报告';
      });
  });

  /* ---------------- 报告库 ---------------- */

  var searchTimer = null;
  el.searchInput.addEventListener('input', function () {
    state.keyword = el.searchInput.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadReports, 320);
  });
  el.refreshBtn.addEventListener('click', function () { loadReports(); });

  function loadReports() {
    var query = state.keyword ? '?keyword=' + encodeURIComponent(state.keyword) : '';
    el.reportList.innerHTML = '<div class="empty">加载中…</div>';
    el.reportEmpty.classList.add('hidden');
    rsApi.request('/api/reports' + query)
      .then(function (data) {
        state.reports = data.items || [];
        // 只保留仍然存在的选中项
        var ids = new Set(state.reports.map(function (r) { return r.id; }));
        state.selected.forEach(function (id) { if (!ids.has(id)) state.selected.delete(id); });
        renderReports();
      })
      .catch(function (err) {
        el.reportList.innerHTML = '<div class="empty">加载失败：' + esc(err.message) + '</div>';
      });
  }

  function renderReports() {
    if (!state.reports.length) {
      el.reportList.innerHTML = '';
      el.emptyText.textContent = state.keyword ? '没有匹配「' + state.keyword + '」的报告' : '还没有报告，先去上传一份';
      el.reportEmpty.classList.remove('hidden');
      updateSelection();
      return;
    }
    el.reportEmpty.classList.add('hidden');
    el.reportList.innerHTML = state.reports.map(function (r) {
      var files = (r.files || []).map(function (f) {
        return '<li>' +
          '<span class="ext">' + esc(fmt.ext(f.name)) + '</span>' +
          '<span class="fname">' + esc(f.name) + '</span>' +
          '<span class="fsize" style="font-size:11.5px;color:#667085;white-space:nowrap">' + fmt.bytes(f.size) + '</span>' +
          '<button class="fopen" type="button" data-act="open" data-file="' + f.id + '">打开</button>' +
          '</li>';
      }).join('');
      var metaBits = [];
      if (r.customer_name) metaBits.push(esc(r.customer_name));
      if (r.report_date) metaBits.push(esc(r.report_date));
      metaBits.push(r.file_count + ' 个文件');
      metaBits.push(fmt.bytes(r.total_bytes));
      return '<div class="item' + (state.selected.has(r.id) ? ' selected' : '') + '" data-id="' + r.id + '">' +
        '<div class="check" data-act="toggle">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>' +
        '</div>' +
        '<div class="item-body">' +
        '<div class="item-title">' + esc(r.title) + '</div>' +
        '<div class="item-meta">' + metaBits.map(function (m) { return '<span>' + m + '</span>'; }).join('<span>·</span>') + '</div>' +
        (files ? '<ul class="item-files">' + files + '</ul>' : '') +
        '<div class="item-actions">' +
        '<button type="button" data-act="preview">预览首份</button>' +
        '<button type="button" data-act="delete" class="danger">删除</button>' +
        '</div>' +
        '</div>' +
        '</div>';
    }).join('');
    updateSelection();
  }

  el.reportList.addEventListener('click', function (event) {
    var item = event.target.closest('.item');
    if (!item) return;
    var id = Number(item.dataset.id);
    var actionEl = event.target.closest('[data-act]');
    var act = actionEl ? actionEl.dataset.act : 'toggle';

    if (act === 'open' && actionEl.dataset.file) {
      openFile(Number(actionEl.dataset.file));
    } else if (act === 'preview') {
      var report = state.reports.filter(function (r) { return r.id === id; })[0];
      var first = report && (report.files || [])[0];
      if (first) openFile(first.id); else showToast('这份报告没有文件');
    } else if (act === 'delete') {
      deleteReport(id);
    } else {
      toggleSelect(id);
    }
  });

  function toggleSelect(id) {
    if (state.selected.has(id)) state.selected.delete(id);
    else state.selected.add(id);
    var node = el.reportList.querySelector('.item[data-id="' + id + '"]');
    if (node) node.classList.toggle('selected', state.selected.has(id));
    updateSelection();
  }

  function updateSelection() {
    el.selCount.textContent = String(state.selected.size);
    el.maskCount.textContent = String(state.selected.size);
    el.actionBar.classList.toggle('show', state.tab === 'reports' && state.selected.size > 0);
  }

  function deleteReport(id) {
    var report = state.reports.filter(function (r) { return r.id === id; })[0];
    if (!report) return;
    if (!window.confirm('彻底删除报告「' + report.title + '」？\n\n报告记录和磁盘上的原始文件都会被删除，无法恢复，已发出去的链接也会立刻失效。')) return;
    if (!window.confirm('再确认一次：真的要永久删除「' + report.title + '」吗？')) return;
    rsApi.request('/api/reports/' + id, { method: 'DELETE' })
      .then(function () {
        state.selected.delete(id);
        showToast('已彻底删除');
        loadReports();
      })
      .catch(function (err) { showToast(err.message || '删除失败'); });
  }

  function openFile(fileId) {
    var url = rsApi.base + '/api/files/' + fileId;
    fetch(url, { headers: { Authorization: 'Bearer ' + rsApi.token() } })
      .then(function (res) {
        if (!res.ok) throw new Error('打开失败（' + res.status + '）');
        return res.blob();
      })
      .then(function (blob) {
        var objectUrl = URL.createObjectURL(blob);
        var win = window.open(objectUrl, '_blank');
        if (!win) {
          var a = document.createElement('a');
          a.href = objectUrl;
          a.target = '_blank';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
        setTimeout(function () { URL.revokeObjectURL(objectUrl); }, 120000);
      })
      .catch(function (err) { showToast(err.message || '打开失败'); });
  }

  /* ---------------- 生成分享 ---------------- */

  el.createShareBtn.addEventListener('click', function () {
    if (!state.selected.size) return;
    el.maskCount.textContent = String(state.selected.size);
    el.shareNote.value = '';
    // 只选一份时，默认用报告名称当标题
    var picked = state.reports.filter(function (r) { return state.selected.has(r.id); });
    el.shareTitle.value = picked.length === 1 ? picked[0].title : '';
    el.shareMask.classList.add('show');
  });

  el.shareCancel.addEventListener('click', function () { el.shareMask.classList.remove('show'); });
  el.shareMask.addEventListener('click', function (event) {
    if (event.target === el.shareMask) el.shareMask.classList.remove('show');
  });

  el.expireChips.addEventListener('click', function (event) {
    var chip = event.target.closest('[data-hours]');
    if (!chip) return;
    Array.prototype.forEach.call(el.expireChips.children, function (c) { c.classList.remove('active'); });
    chip.classList.add('active');
    state.hours = Number(chip.dataset.hours);
  });

  el.shareConfirm.addEventListener('click', function () {
    if (!state.selected.size) return;
    el.shareConfirm.disabled = true;
    el.shareConfirm.textContent = '生成中…';
    rsApi.request('/api/shares', {
      method: 'POST',
      body: {
        report_ids: Array.from(state.selected),
        expires_in_hours: state.hours,
        title: el.shareTitle.value.trim(),
        note: el.shareNote.value.trim(),
      },
    })
      .then(function (share) {
        el.shareMask.classList.remove('show');
        el.resultLink.value = shareLinkOf(share);
        el.resultMask.classList.add('show');
        state.selected.clear();
        updateSelection();
        el.reportList.querySelectorAll('.item.selected').forEach(function (n) { n.classList.remove('selected'); });
        loadReports();
        loadShares();
      })
      .catch(function (err) { showToast(err.message || '生成失败'); })
      .then(function () {
        el.shareConfirm.disabled = false;
        el.shareConfirm.textContent = '生成链接';
      });
  });

  el.copyLinkBtn.addEventListener('click', function () {
    copy(el.resultLink.value, '链接已复制，可以直接发给客户');
  });
  el.resultClose.addEventListener('click', function () { el.resultMask.classList.remove('show'); });
  el.openLinkBtn.addEventListener('click', function () {
    window.open(el.resultLink.value, '_blank');
  });
  el.resultMask.addEventListener('click', function (event) {
    if (event.target === el.resultMask) el.resultMask.classList.remove('show');
  });

  /* ---------------- 分享记录 ---------------- */

  function loadShares() {
    rsApi.request('/api/shares')
      .then(function (data) {
        state.shares = data.items || [];
        renderShares();
      })
      .catch(function (err) {
        el.shareList.innerHTML = '<div class="empty">加载失败：' + esc(err.message) + '</div>';
      });
  }

  function badgeOf(share) {
    if (share.status === 1) return '<span class="badge badge-used">已下载</span>';
    if (share.status === 2) return '<span class="badge badge-void">已作废</span>';
    if (share.status_text === '已过期') return '<span class="badge badge-void">已过期</span>';
    return '<span class="badge badge-wait">待使用</span>';
  }

  function renderShares() {
    if (!state.shares.length) {
      el.shareList.innerHTML = '';
      el.shareEmpty.classList.remove('hidden');
      return;
    }
    el.shareEmpty.classList.add('hidden');
    el.shareList.innerHTML = state.shares.map(function (s) {
      var ops = [];
      if (s.status === 0) {
        ops.push('<button class="btn btn-ghost btn-sm" type="button" data-act="copy" data-key="' + esc(s.key) + '">复制链接</button>');
        ops.push('<button class="btn btn-ghost btn-sm" type="button" data-act="open" data-key="' + esc(s.key) + '">预览</button>');
        ops.push('<button class="btn btn-danger btn-sm" type="button" data-act="revoke" data-id="' + s.id + '">作废</button>');
      } else {
        ops.push('<button class="btn btn-ghost btn-sm" type="button" data-act="copy" data-key="' + esc(s.key) + '">复制链接</button>');
      }
      return '<div class="share-card">' +
        '<div class="share-top">' +
        '<div><div class="share-title">' + esc(s.title || '报告资料') + '</div>' +
        '<div class="share-meta">' + s.report_count + ' 份报告 · ' + s.file_count + ' 个文件 · ' + fmt.bytes(s.total_bytes) + '</div>' +
        '<div class="share-meta">生成 ' + fmt.dateFull(s.created_at) + (s.expires_at ? ' · 有效期至 ' + fmt.dateFull(s.expires_at) : '') + '</div></div>' +
        badgeOf(s) +
        '</div>' +
        '<div class="share-link">' + esc(shareLinkOf(s)) + '</div>' +
        '<div class="share-ops">' + ops.join('') + '</div>' +
        '</div>';
    }).join('');
  }

  el.shareList.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-act]');
    if (!btn) return;
    var act = btn.dataset.act;
    if (act === 'copy') {
      copy(buildShareUrl(btn.dataset.key));
    } else if (act === 'open') {
      window.open(buildShareUrl(btn.dataset.key), '_blank');
    } else if (act === 'revoke') {
      if (!window.confirm('作废后客户将无法下载，确定吗？')) return;
      rsApi.request('/api/shares/' + btn.dataset.id + '/revoke', { method: 'POST' })
        .then(function () { showToast('已作废'); loadShares(); })
        .catch(function (err) { showToast(err.message || '操作失败'); });
    }
  });

  /* ---------------- 退出 ---------------- */

  el.logoutBtn.addEventListener('click', function () {
    rsApi.clearSession();
    location.replace('index.html');
  });

  /* ---------------- 启动 ---------------- */

  switchTab('upload');
})();
