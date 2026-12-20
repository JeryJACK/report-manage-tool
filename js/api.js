/* 统一封装：接口调用、登录态、提示、格式化。所有页面共用。 */
(function () {
  var TOKEN_KEY = 'rs_token';
  var USER_KEY = 'rs_user';
  var cfg = window.APP_CONFIG || {};
  var base = String(cfg.apiBase || '').replace(/\/+$/, '');

  var api = {
    base: base,
    token: function () {
      return localStorage.getItem(TOKEN_KEY) || '';
    },
    user: function () {
      try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; }
    },
    setSession: function (token, user) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user || {}));
    },
    clearSession: function () {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    },
    requireLogin: function () {
      if (!api.token()) {
        location.replace('index.html');
        return false;
      }
      return true;
    },
    request: function (path, options) {
      options = options || {};
      var method = options.method || 'GET';
      var headers = Object.assign({}, options.headers || {});
      if (options.auth !== false) {
        var t = api.token();
        if (t) headers.Authorization = 'Bearer ' + t;
      }
      var body = options.body;
      if (body && !(body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
      }
      return fetch(base + path, { method: method, headers: headers, body: body })
        .then(function (res) {
          if (res.status === 401 && options.auth !== false) {
            api.clearSession();
            if (!/index\.html$|\/$/.test(location.pathname)) location.replace('index.html');
            throw new Error('登录已过期，请重新登录');
          }
          var ct = res.headers.get('content-type') || '';
          if (ct.indexOf('application/json') === -1) {
            return res.arrayBuffer().then(function (buf) {
              if (!res.ok) throw new Error('服务异常（' + res.status + '）');
              return buf;
            });
          }
          return res.text().then(function (text) {
            var data = null;
            try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
            if (!res.ok) {
              var msg = (data && data.detail) || '请求失败（' + res.status + '）';
              if (Array.isArray(msg)) msg = '提交内容格式不对';
              var err = new Error(typeof msg === 'string' ? msg : '请求失败');
              err.status = res.status;
              throw err;
            }
            return data;
          });
        });
    },

    /* 上传：带进度回调 */
    upload: function (path, formData, onProgress) {
      return new Promise(function (resolve, reject) {
        var xhr = new XMLHttpRequest();
        xhr.open('POST', base + path);
        var t = api.token();
        if (t) xhr.setRequestHeader('Authorization', 'Bearer ' + t);
        xhr.upload.onprogress = function (e) {
          if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
        };
        xhr.onload = function () {
          var data = null;
          try { data = JSON.parse(xhr.responseText); } catch (e) { data = null; }
          if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
          if (xhr.status === 401) {
            api.clearSession();
            location.replace('index.html');
            return reject(new Error('登录已过期'));
          }
          reject(new Error((data && data.detail) || '上传失败（' + xhr.status + '）'));
        };
        xhr.onerror = function () { reject(new Error('网络中断，请检查网络后重试')); };
        xhr.ontimeout = function () { reject(new Error('上传超时，请检查网络')); };
        xhr.send(formData);
      });
    },
  };

  var fmt = {
    bytes: function (n) {
      n = Number(n || 0);
      if (n < 1024) return n + ' B';
      if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
      if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
      return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
    },
    date: function (value) {
      if (!value) return '';
      var s = String(value).replace('T', ' ');
      return s.length >= 16 ? s.slice(5, 16) : s;
    },
    dateFull: function (value) {
      if (!value) return '';
      return String(value).replace('T', ' ').slice(0, 16);
    },
    ext: function (name) {
      var m = /\.([a-z0-9]+)$/i.exec(name || '');
      return m ? m[1].toLowerCase() : 'file';
    },
    today: function () {
      var d = new Date();
      var p = function (v) { return (v < 10 ? '0' : '') + v; };
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    },
  };

  function escapeHtml(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  var toastTimer = null;
  function toast(message, ms) {
    var el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 2200);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        ok ? resolve() : reject(new Error('复制失败'));
      } catch (e) {
        document.body.removeChild(ta);
        reject(e);
      }
    });
  }

  window.rsApi = api;
  window.rsFmt = fmt;
  window.rsToast = toast;
  window.rsCopy = copyText;
  window.rsEscape = escapeHtml;
})();
