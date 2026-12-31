// The host layout loads index.js on every project page. Only a failed, same-origin
// Garden document needs a recovery action here. WebGL errors belong to the frame.
(function () {
    'use strict';
    var frame = document.getElementById('version2');
    if (!frame || typeof window.URL !== 'function' || typeof window.URLSearchParams !== 'function') return;
    var page;
    try {
        page = new URL(frame.src);
        if (!page.searchParams) return;
    } catch (error) {
        return;
    }
    var english = /\/v2\.en\.html$/.test(page.pathname);
    var notice;

    function clearNotice() {
        frame.hidden = false;
        if (notice) notice.remove();
        notice = null;
    }

    function checkDocument() {
        var inner = frame.contentDocument;
        if (!inner || inner.readyState !== 'complete' || inner.URL === 'about:blank') return;
        if (new URL(inner.URL).pathname !== page.pathname) return;
        if (inner.getElementById('garden-app') || inner.getElementById('fallback')) {
            if (notice) clearNotice();
            return;
        }
        if (notice) return;
        notice = document.createElement('main');
        notice.id = 'garden-frame-error';
        notice.setAttribute('role', 'alert');
        var text = document.createElement('p');
        text.textContent = english ? 'The garden page could not load.' : 'Страница сада не загрузилась.';
        var retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = english ? 'Retry' : 'Повторить';
        retry.onclick = function () {
            clearNotice();
            frame.src = page.href;
        };
        var list = document.createElement('a');
        var lite = new URL(page.href);
        lite.searchParams.set('lite', '1');
        list.href = lite.href;
        list.textContent = english ? 'Try the project list' : 'Попробовать открыть список проектов';
        notice.append(text, retry, list);
        frame.hidden = true;
        document.body.appendChild(notice);
        retry.focus();
    }

    frame.addEventListener('load', checkDocument);
    checkDocument();
}());
