/* 客户分享页：只认 URL 里的 key，不含任何管理入口 */
(function () {
  var esc = window.rsEscape;
  var fmt = window.rsFmt;

  var el = {};
  ['heroTitle', 'heroMeta', 'cardLoading', 'cardOk', 'cardState', 'stateIcon', 'stateTitle',
    'stateDesc', 'reportBlocks', 'noteBox', 'downloadBtn', 'progress', 'progressText',
    'wechatHint', 'footerTip', 'onceNotice'].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  var KEY = new URLSearchParams(location.search).get('key') || '';
  var isWeChat = /MicroMessenger/i.test(navigator.userAgent);
  var downloading = false;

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
          used: ['✅', '链接已失效', '这条链接已经下载过了。一次性链接只能使用一次，如有需要请联系发件人重新发送。'],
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
        return '<div class="file-line">' +
          '<span class="ext">' + esc(fmt.ext(file.name)) + '</span>' +
          '<span class="nm">' + esc(file.name) + '</span>' +
          '<span class="sz">' + fmt.bytes(file.size) + '</span>' +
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

    el.downloadBtn.addEventListener('click', startDownload);
  }

  function startDownload() {
    if (downloading) return;
    if (!window.confirm('下载后链接将立即失效，且只能下载这一次。\n\n确定现在下载吗？')) return;
    downloading = true;
    el.downloadBtn.disabled = true;
    el.downloadBtn.textContent = '正在打包，请稍候…';
    el.progress.classList.add('on');
    el.progressText.classList.remove('hidden');
    el.progressText.textContent = '正在准备文件…';

    requestZip(KEY, function (ratio) {
      var pct = Math.round(ratio * 100);
      el.progress.querySelector('i').style.width = pct + '%';
      el.progressText.textContent = '下载中 ' + pct + '%';
    })
      .then(function (result) {
        saveBlob(result.blob, result.filename);
        showState('✅', '下载已开始', '文件正在保存，链接已失效（只能下载一次）。如果没有自动保存，请在浏览器的「下载」里查看，或用系统文件管理器打开。');
        el.footerTip.textContent = '如需再次获取，请联系发件人重新生成链接';
      })
      .catch(function (err) {
        downloading = false;
        el.downloadBtn.disabled = false;
        el.downloadBtn.textContent = '重新下载';
        el.progress.classList.remove('on');
        el.progressText.classList.add('hidden');
        if (err.status === 410) {
          showState('✅', '链接已失效', err.message || '这条链接已经使用过了，请联系发件人重新发送。');
          return;
        }
        rsToast(err.message || '下载失败，请重试');
      });
  }

  function requestZip(key, onProgress) {
    return new Promise(function (resolve, reject) {
      var url = rsApi.base + '/api/share/download?key=' + encodeURIComponent(key);
      var xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.responseType = 'blob';
      xhr.timeout = 10 * 60 * 1000;
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && e.total && onProgress) onProgress(e.loaded / e.total);
      };
      xhr.onprogress = function (e) {
        if (e.lengthComputable && e.total && onProgress) onProgress(e.loaded / e.total);
      };
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve({
            blob: xhr.response,
            filename: parseFilename(xhr.getResponseHeader('Content-Disposition')) || '报告资料.zip',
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
    a.download = filename;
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
