(function () {
  var mod = (window.flarum && window.flarum.reg && typeof window.flarum.reg.get === 'function')
    ? window.flarum.reg.get('core', 'admin/app')
    : null;
  var app = (mod && mod.default) ? mod.default : mod;

  function genToken() {
    var chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    var bytes = new Uint8Array(36);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var j = 0; j < bytes.length; j++) bytes[j] = Math.floor(Math.random() * 256);
    }
    var out = 'fmcp_';
    for (var i = 0; i < bytes.length; i++) out += chars[bytes[i] % chars.length];
    return out;
  }

  function copyText(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        if (app && app.alerts) app.alerts.show({ type: 'success' }, label + ' panoya kopyalandı.');
      });
    } else {
      window.prompt(label + ':', text);
    }
  }

  if (app && app.initializers) {
    app.initializers.add('framio/mcp', function () {
      var reg = app.registry || app.extensionData;
      if (!reg) return;

      reg.for('framio-mcp').registerSetting(function () {
        var m = window.m;
        var stream = this.setting('framio-mcp.token');
        var token = (stream() || '').trim();
        var apiUrl = (window.location.origin || '') + '/api/mcp';
        var serverKey = (window.location.hostname || 'framio').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-mcp';
        var jsonSnippet = JSON.stringify(
          (function () {
            var obj = {};
            obj[serverKey] = {
              serverUrl: apiUrl,
              headers: { Authorization: 'Bearer ' + (token || '<ANAHTAR>') },
            };
            return obj;
          })(),
          null,
          2
        );
        var tokenUrl = apiUrl + (token ? '?token=' + encodeURIComponent(token) : '');

        return m('div', { className: 'Form-group' }, [
          m('label', { style: 'font-weight:700;display:block;margin-bottom:6px;' }, 'MCP Gizli Erişim Anahtarı (Bearer Token)'),
          m('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;' }, [
            m('input', {
              className: 'FormControl',
              type: 'text',
              style: 'flex:1;min-width:260px;font-family:monospace;',
              value: token,
              placeholder: 'Otomatik üretmek için sağdaki butona tıklayın',
              oninput: function (e) { stream(e.target.value); },
            }),
            m('button', {
              type: 'button',
              className: 'Button Button--primary',
              onclick: function () {
                stream(genToken());
                if (m.redraw) m.redraw();
              },
            }, 'Otomatik Anahtar Üret'),
          ]),
          m('div', { style: 'margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;' }, [
            m('button', {
              type: 'button',
              className: 'Button',
              disabled: !token,
              onclick: function () { copyText(tokenUrl, 'Tek Satır MCP Bağlantı URL (Claude Web / Mobil)'); },
            }, 'Tek Satır URL Kopyala (Claude Web / Mobil)'),
            m('button', {
              type: 'button',
              className: 'Button',
              disabled: !token,
              onclick: function () { copyText(jsonSnippet, 'Antigravity / Claude Desktop JSON'); },
            }, 'Antigravity / Claude JSON Kopyala'),
            m('button', {
              type: 'button',
              className: 'Button',
              onclick: function () { copyText(apiUrl, 'MCP Endpoint URL'); },
            }, 'Sadece Endpoint URL Kopyala'),
          ]),
          m('p', { className: 'helpText', style: 'margin-top:8px;' },
            'Önce "Otomatik Anahtar Üret" ve ardından "Değişiklikleri Kaydet" butonuna tıklayın. Sonra yukarıdaki tek tıkla kopyalama butonlarıyla Antigravity veya Claude\'a doğrudan yapıştırabilirsiniz.'
          ),
        ]);
      });
    });
  }
  module.exports = {};
})();
