// Мост Android-обёртки PSBees. Внедряется в страницу ДО приложения
// (MainActivity подставляет этот файл при запросе /android-bridge.js).
//
// Зачем: в браузере проект и экспорты сохраняются кликом по
//   <a download href="blob:…">  (см. download() в src/pcb/zip.ts)
// а WebView по такой ссылке файл на диск не пишет. Перехватываем клики
// и отдаём байты нативному коду, который кладёт их в «Загрузки».
(function () {
  'use strict';
  var native = window.AndroidBridge;
  if (!native) return;

  var nativeClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var name = this.getAttribute('download');
    var href = this.href || '';
    var isLocal = href.indexOf('blob:') === 0 || href.indexOf('data:') === 0;
    if (!name || !isLocal) return nativeClick.apply(this, arguments);
    var anchor = this;
    fetch(href)
      .then(function (r) { return r.blob(); })
      .then(function (blob) {
        var fr = new FileReader();
        fr.onload = function () {
          var data = String(fr.result || '');
          var comma = data.indexOf(',');
          native.saveFile(name, data.slice(comma + 1), blob.type || 'application/octet-stream');
        };
        fr.onerror = function () { nativeClick.call(anchor); };
        fr.readAsDataURL(blob);
      })
      .catch(function () { nativeClick.call(anchor); });
  };

  // Кнопка «Закрыть приложение» ищет window.psbees.closeApp (в Electron/бинарной
  // сборке) — здесь она закрывает Activity.
  window.psbees = window.psbees || {};
  window.psbees.closeApp = function () { native.closeApp(); };

  // Ручная проверка обновлений (диалог автообновления PSBees).
  window.psbees.checkUpdate = function () { native.checkUpdate(); };
})();
