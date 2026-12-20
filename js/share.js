/* 客户分享页：只认 URL 里的 key，没有管理入口。
   规则（按产品要求）：首次打开起 N 分钟内有效，期间可反复查看 / 翻页 / 长按保存 / 下载原件；
   到期自动失效。微信内置浏览器不允许下载文件，所以页面内直接渲染图片与 PDF 页面。 */
(function () {
  var esc = window.rsEscape;
  var fmt = window.rsFmt;

  var el = {};
  ['heroTitle', 'heroMeta', 'cardLoading', 'cardOk', 'cardState', 'stateIcon', 'stateTitle',
    'stateDesc', 'reportBlocks', 'noteBox', 'tipLine', 'footerTip', 'timerNote', 'validMin',
    'countdown', 'wxMask', 'wxLink', 'wxCopy', 'wxClose'].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  var KEY = new URLSearchParams(location.search).get('key') || '';
  var isWeChat = /MicroMessenger/i.test(navigator.userAgent);
  var confirmed = false;
  var busy = false;
  var timer = null;
  var deadline = 0;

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

  el.wxCopy.addEventListener('click', copyLink);
  el.wxClose.addEventListener('click', closeSheet);
  el.wxMask.addEventListener('click', function (e) {
    if (e.target === el.wxMask) closeSheet();
  });

  rsApi.request('/api/share/info?key=' + encodeURIComponent(KEY), { auth: false })
    .then(function (info) {
      if (info.status !== 'ok') {
        var map = {
          used: ['⌛', '链接已失效', '这条链接的可查看时间已结束。需要再次查看请联系发件人重新发送。'],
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

  function assetUrl(fileId, page) {
    var url = rsApi.base + '/api/share/asset?key=' + encodeURIComponent(KEY) +
      '&file_id=' + encodeURIComponent(fileId);
    if (page) url += '&page=' + encodeURIComponent(page);
    return url;
  }

  function render(info) {
    el.cardLoading.classList.add('hidden');
    el.cardOk.classList.remove('hidden');

    document.title = info.title || '报告资料';
    el.heroTitle.textContent = info.title || '报告资料';

    var bits = [];
    bits.push((info.report_count || 0) + ' 份报告');
    bits.push((info.file_count || 0) + ' 个文件');
    bits.push(fmt.bytes(info.total_bytes));
    el.heroMeta.textContent = bits.join(' · ');

    if (info.view_minutes) el.validMin.textContent = info.view_minutes;

    if (info.note) {
      el.noteBox.innerHTML = '<b>发件人留言：</b>' + esc(info.note).replace(/\n/g, '<br>');
      el.noteBox.classList.remove('hidden');
    }

    el.reportBlocks.innerHTML = (info.reports || []).map(function (report) {
      var meta = [];
      if (report.customer_name) meta.push(esc(report.customer_name));
      if (report.report_date) meta.push(esc(report.report_date));
      return '<div class="report-block">' +
        '<div class="rb-title">' + esc(report.title) + '</div>' +
        (meta.length ? '<div class="rb-meta">' + meta.join(' · ') + '</div>' : '') +
        (report.files || []).map(fileBlock).join('') +
        '</div>';
    }).join('');

    el.reportBlocks.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.pv-dl') : null;
      if (!btn || busy) return;
      downloadOriginal(btn);
    });

    startCountdown(info.remaining_seconds || 0);
  }

  function fileBlock(file) {
    var head = '<div class="pv-head">' +
      '<span class="ext">' + esc(fmt.ext(file.name)) + '</span>' +
      '<span class="nm">' + esc(file.name) + '</span>' +
      '<span class="sz">' + fmt.bytes(file.size) + '</span>' +
      '</div>';

    var body = '';
    if (file.kind === 'image') {
      body = '<img class="pv-img" src="' + assetUrl(file.id) + '" alt="' + esc(file.name) + '">';
    } else if (file.kind === 'pdf' && file.pages > 0) {
      var pages = [];
      for (var p = 1; p <= file.pages; p += 1) {
        pages.push('<img class="pv-img" ' + (p > 2 ? 'loading="lazy" ' : '') +
          'src="' + assetUrl(file.id, p) + '" alt="第 ' + p + ' 页">');
      }
      body = '<div class="pv-pages">' + pages.join('') + '</div>' +
        '<div class="pv-pages-tip">共 ' + file.pages + ' 页，可上下滑动查看；长按任一页可保存</div>';
    } else if (file.kind === 'pdf') {
      body = '<div class="pv-error">PDF 预览生成失败，请点「下载原件」获取</div>';
    } else {
      body = '<div class="pv-error">该文件不支持在线预览，请点「下载原件」获取</div>';
    }

    var dl = '<button class="pv-dl" type="button" data-file="' + file.id +
      '" data-name="' + esc(file.name) + '">下载原件</button>';

    return '<div class="pv-file">' + head + body +
      '<div class="pv-actions"><span class="pv-hint">' +
      (file.kind === 'image' ? '长按图片可保存到相册' : '长按页面图片可保存') +
      '</span>' + dl + '</div></div>';
  }

  function startCountdown(seconds) {
    deadline = Date.now() + Math.max(0, seconds) * 1000;
    tick();
    if (timer) clearInterval(timer);
    timer = setInterval(tick, 1000);
  }

  function tick() {
    var left = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
    if (left <= 0) {
      clearInterval(timer);
      el.countdown.textContent = '已结束';
      showState('⌛', '链接已失效', '可视时间已结束。需要再次查看请联系发件人重新发送。');
      return;
    }
    var m = Math.floor(left / 60);
    var s = left % 60;
    el.countdown.textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function downloadOriginal(btn) {
    var fileId = Number(btn.getAttribute('data-file'));
    if (!fileId) return;

    // 微信内置浏览器会拦截脚本下载（弹「可在浏览器打开此网页来下载文件」），
    // 这里不发起请求，只给出去浏览器的两种办法。
    if (isWeChat) {
      el.wxLink.value = rsApi.base + '/api/share/file?key=' + encodeURIComponent(KEY) +
        '&file_id=' + encodeURIComponent(fileId);
      el.wxMask.classList.add('show');
      return;
    }

    var name = btn.getAttribute('data-name') || '';
    if (!confirmed) {
      if (!window.confirm('即将下载原件：' + name + '\n\n确定继续吗？')) return;
      confirmed = true;
    }

    busy = true;
    btn.disabled = true;
    btn.textContent = '下载中…';

    requestFile(KEY, fileId)
      .then(function (result) {
        busy = false;
        btn.disabled = false;
        btn.textContent = '下载原件';
        saveBlob(result.blob, result.filename || name);
        rsToast('已开始保存：' + (result.filename || name));
      })
      .catch(function (err) {
        busy = false;
        btn.disabled = false;
        btn.textContent = '重试';
        if (err.status === 410) {
          showState('⌛', '链接已失效', err.message || '这条链接已失效，请联系发件人重新发送。');
          return;
        }
        rsToast(err.message || '下载失败，请重试');
      });
  }

  function closeSheet() {
    el.wxMask.classList.remove('show');
  }

  function copyLink() {
    var text = el.wxLink.value;
    function done() { rsToast('已复制，去浏览器粘贴打开'); }
    function fallback() {
      el.wxLink.removeAttribute('readonly');
      el.wxLink.select();
      el.wxLink.setSelectionRange(0, text.length);
      try {
        document.execCommand('copy');
        done();
      } catch (e) {
        rsToast('请长按输入框手动复制链接');
      }
      el.wxLink.setAttribute('readonly', 'readonly');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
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
    }, 6000);
  }
})();
