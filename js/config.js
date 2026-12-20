/* 唯一需要改的文件：把 apiBase 换成你 ECS 上的接口地址。
   上线后必须是 https:// 开头的域名，否则 GitHub Pages（https）页面调用会被浏览器拦截。 */
window.APP_CONFIG = {
  // 例：https://api.yourdomain.com  或  https://your-server-ip（不建议，证书难配）
  apiBase: 'https://api.yourdomain.com',

  // 前端展示名（留空则用后端 /api/meta 返回的名字）
  appName: '报告分享台',
};

// 本地联调：用 Live Server / 直接开文件时自动打到本机后端
(function () {
  var h = location.hostname;
  if (h === 'localhost' || h === '127.0.0.1' || h === '') {
    window.APP_CONFIG.apiBase = 'http://127.0.0.1:8100';
  }
})();
