/* 客户分享页：只认 URL 里的 key，不含任何管理入口
   下载规则：每个文件单独下载原件（PDF/图片，不打包），每个文件只能下一次，
   全部文件下载完后链接自动失效。 */
(function () {
  var esc = window.rsEscape;
  var fmt = window.rsFmt;

  var el = {};
  ['heroTitle', 'heroMeta', 'cardLoading', 'cardOk', 'cardState', 'stateIcon', 'stateTitle',
    'stateDesc', 'reportBlocks', 'noteBox', 'progressText', 'wechatHint', 'footerTip',
    'onceNotice'].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  var KEY = new URLSearchParams(location.search).get('key') || '';
  var isWeChat = /MicroMessenger/i.test(navigator.userAgent);
  var confirmed = false;
  var busy = false;
  var pending = 0;

  function showState(icon, title, desc) {
    el.cardLoading.classList.add('hidden');
    el.cardOk.classList.add('hidden');
    el.cardState.classList.remove('hidden');
    el.stateIcon.textContent = icon;
    el.stateTitle.textContent = title;
    el.stateDesc.textContent = desc;
  }

  if (!KEY) {
    showState('🔗', '链接不完整', '请向发件人索取完整的分享链接。');
    return;
  }

  if (isWeChat) el.wechatHint.style.display = 'block';

  rsApi.request('/api/share/info?key=' + encodeURIComponent(KEY), { auth: false })
    .then(function (info) {
      if (info.status !== 'ok') {
        var map = {
          used: ['✅', '链接已失效', '这条链接已经下载完了。一次性链接只能使用一次，如有需要请联系发件人重新发送。'],
          expired: ['⏰', '链接已过期', '这条分享链接已超过有效期，请联系发件人重新生成。'],
          revoked: ['🚫', '链接已被作废', '发件人已取消本次分享，请联系对方重新发送。'],
          not_found: ['❓', '链接无效', '请确认链接是否复制完整，或联系发件人重新发送。'],
        };
        var view = map[info.status] || ['❓', '链接不可用', info.message || '请稍后重试。'];
        showState(view[0], view[1], view[2]);
        return;
      }
      render(info);
    })
    .catch(function (err) {
      showState('⚠️', '读取失败', (err.message || '网络异常') + '，请检查网络后刷新重试。');
    });

  function render(info) {
    el.cardLoading.classList.add('hidden');
    el.cardOk.classList.remove('hidden');

    document.title = info.title || '报告资料';
    el.heroTitle.textContent = info.title || '报告资料';

    var bits = [];
    bits.push((info.report_count || 0) + ' 份报告');
    bits.push((info.file_count || 0) + ' 个文件');
    bits.push(fmt.bytes(info.total_bytes));
    if (info.expires_at) bits.push('有效期至 ' + fmt.dateFull(info.expires_at));
    el.heroMeta.textContent = bits.join(' · ');

    if (info.note) {
      el.noteBox.innerHTML = '<b>发件人留言：</b>' + esc(info.note).replace(/\n/g, '<br>');
      el.noteBox.classList.remove('hidden');
    }

    el.reportBlocks.innerHTML = (info.reports || []).map(function (report) {
      var files = (report.files || []).map(function (file) {
        var action = file.downloaded
          ? '<span class="file-done">已下载</span>'
          : '<button class="file-dl" type="button" data-file="' + file.id +
            '" data-name="' + esc(file.name) + '">下载</button>';
        return '<div class="file-line">' +
          '<span class="ext">' + esc(fmt.ext(file.name)) + '</span>' +
          '<span class="nm">' + esc(file.name) + '</span>' +
          '<span class="sz">' + fmt.bytes(file.size) + '</span>' +
          action +
          '</div>';
      }).join('');
      var meta = [];
      if (report.customer_name) meta.push(esc(report.customer_name));
      if (report.report_date) meta.push(esc(report.report_date));
      return '<div class="report-block">' +
        '<div class="rb-title">' + esc(report.title) + '</div>' +
        (meta.length ? '<div class="rb-meta">' + meta.join(' · ') + '</div>' : '') +
        files +
        '</div>';
    }).join('');

    pending = typeof info.pending_count === 'number' ? info.pending_count : countPending();
    if (!pending) {
      el.progressText.textContent = '本次分享的文件已全部下载完成，链接已失效。';
    } else {
      el.progressText.textContent = '共 ' + pending + ' 个文件待下载，点每个文件右侧的「下载」即可保存原件。';
    }

    el.reportBlocks.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.file-dl') : null;
      if (!btn || busy) return;
      startFile(btn);
    });
  }

  function countPending() {
    var n = 0;
    el.reportBlocks.querySelectorAll('.file-dl').forEach(function () { n += 1; });
    return n;
  }

  function startFile(btn) {
    var fileId = Number(btn.getAttribute('data-file'));
    var name = btn.getAttribute('data-name') || '';
    if (!fileId) return;

    if (!confirmed) {
      var msg = pending > 1
        ? '每个文件只能下载一次，下载后该文件立即失效。\n\n确定现在下载「' + name + '」吗？'
        : '下载后链接将立即失效，且只能下载这一次。\n\n确定现在下载「' + name + '」吗？';
      if (!window.confirm(msg)) return;
      confirmed = true;
    }

    busy = true;
    btn.disabled = true;
    btn.textContent = '下载中…';

    requestFile(KEY, fileId)
      .then(function (result) {
        busy = false;
        saveBlob(result.blob, result.filename || name);
        btn.outerHTML = '<span class="file-done">已下载</span>';
        pending = Math.max(0, pending - 1);
        if (pending === 0) {
          el.progressText.textContent = '全部文件已下载完成，链接已失效。如需再次获取，请联系发件人重新生成。';
          el.footerTip.textContent = '本链接已使用完毕';
        } else {
          el.progressText.textContent = '已保存，还剩 ' + pending + ' 个文件可下载。';
          rsToast('已保存：' + (result.filename || name));
        }
      })
      .catch(function (err) {
        busy = false;
        if (err.status === 410) {
          btn.outerHTML = '<span class="file-done">已下载</span>';
          pending = Math.max(0, pending - 1);
          rsToast(err.message || '这个文件已经下载过了');
          if (pending === 0) showState('✅', '链接已失效', '本次分享的文件已全部下载完成，链接已失效。');
          return;
        }
        btn.disabled = false;
        btn.textContent = '重试';
        rsToast(err.message || '下载失败，请重试');
      });
  }

  function requestFile(key, fileId) {
    return new Promise(function (resolve, reject) {
      var url = rsApi.base + '/api/share/file?key=' + encodeURIComponent(key) +
        '&file_id=' + encodeURIComponent(fileId);
      var xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.responseType = 'blob';
      xhr.timeout = 10 * 60 * 1000;
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve({
            blob: xhr.response,
            filename: parseFilename(xhr.getResponseHeader('Content-Disposition')) || '',
          });
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          var message = '下载失败（' + xhr.status + '）';
          try {
            var data = JSON.parse(reader.result);
            if (data && data.detail) message = data.detail;
          } catch (e) { /* ignore */ }
          var err = new Error(message);
          err.status = xhr.status;
          reject(err);
        };
        reader.onerror = function () {
          var err = new Error('下载失败（' + xhr.status + '）');
          err.status = xhr.status;
          reject(err);
        };
        reader.readAsText(xhr.response);
      };
      xhr.onerror = function () { reject(new Error('网络中断，请检查网络后重试')); };
      xhr.ontimeout = function () { reject(new Error('下载超时，请切换到网络更好的环境重试')); };
      xhr.send();
    });
  }

  function parseFilename(disposition) {
    if (!disposition) return '';
    var star = /filename\*=utf-8''([^;]+)/i.exec(disposition);
    if (star) {
      try { return decodeURIComponent(star[1]); } catch (e) { return star[1]; }
    }
    var plain = /filename="?([^";]+)"?/i.exec(disposition);
    return plain ? plain[1] : '';
  }

  function saveBlob(blob, filename) {
    if (window.navigator && window.navigator.msSaveOrOpenBlob) {
      window.navigator.msSaveOrOpenBlob(blob, filename);
      return;
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || '文件';
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 4000);
  }
})();
