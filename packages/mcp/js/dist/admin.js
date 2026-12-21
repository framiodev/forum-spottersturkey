(function () {
  var mod = (window.flarum && window.flarum.reg && typeof window.flarum.reg.get === 'function')
    ? window.flarum.reg.get('core', 'admin/app')
    : null;
  var app = (mod && mod.default) ? mod.default : mod;

  if (app && app.initializers) {
    app.initializers.add('framio/mcp', function () {
      var apiUrl = (window.location.origin || '') + '/api/mcp';
      var reg = app.registry || app.extensionData;
      if (reg) {
        reg.for('framio-mcp').registerSetting({
          setting: 'framio-mcp.token',
          label: 'MCP Gizli Erişim Anahtarı (Bearer Token)',
          type: 'text',
          placeholder: 'Örn: fmcp_9xK2pL7vQ4nR8mT1wZ5cY3bN6hJ0',
          help: 'Antigravity, Claude veya diğer MCP istemcilerinin bağlanması için güçlü ve rastgele bir anahtar girin. Bağlantı adresi: ' + apiUrl + ' (Header: Authorization: Bearer <ANAHTAR>)',
        });
      }
    });
  }
  module.exports = {};
})();
