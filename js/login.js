/* 登录页 */
(function () {
  var form = document.getElementById('loginForm');
  var username = document.getElementById('username');
  var password = document.getElementById('password');
  var btn = document.getElementById('submitBtn');
  var errBox = document.getElementById('errBox');
  var LAST_USER = 'rs_last_user';

  function showError(message) {
    errBox.textContent = message;
    errBox.classList.add('show');
  }

  function clearError() {
    errBox.textContent = '';
    errBox.classList.remove('show');
  }

  username.value = localStorage.getItem(LAST_USER) || '';
  if (username.value) password.focus(); else username.focus();

  // 已有有效登录态就直接进管理页
  if (rsApi.token()) {
    rsApi.request('/api/auth/me')
      .then(function () { location.replace('manage.html'); })
      .catch(function () { rsApi.clearSession(); });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    clearError();
    var u = username.value.trim();
    var p = password.value;
    if (!u || !p) {
      showError('请填写账号和密码');
      return;
    }
    btn.disabled = true;
    btn.textContent = '登录中…';
    rsApi.request('/api/auth/login', {
      method: 'POST',
      auth: false,
      body: { username: u, password: p },
    })
      .then(function (data) {
        rsApi.setSession(data.token, data.user);
        localStorage.setItem(LAST_USER, u);
        location.replace('manage.html');
      })
      .catch(function (err) {
        showError(err.message || '登录失败');
        btn.disabled = false;
        btn.textContent = '登 录';
      });
  });
})();
