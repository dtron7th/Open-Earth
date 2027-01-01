/* Open Earth - the connection to the AI (Claude), and the AI usage window.
   Open Earth uses the same server as Xuan CAD: the Claude key stays on that server. People open it with the key of their Open Earth Pro
   (EARTH-...; a Xuan CAD key does not work here), and what they use counts towards two limits of its own, a 5-hour session and a week. The server keeps the real count; this copy only shows it. */
(function () {
    'use strict';
    var KEY = 'Open_Earth_AI', USE = 'Open_Earth_AI_Usage', SERVER = String((window.EDGE_AI || {}).server || '').replace(/\/+$/, '');
    var button = document.querySelector('.Usage_Button'), back = document.querySelector('.Usage');
    var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
    var keep = function (k, v) { try { if (v) { localStorage.setItem(k, JSON.stringify(v)); } else { localStorage.removeItem(k); } } catch (e) { /* storage is off: kept until the app closes */ } };
    var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) { e.className = cls; } if (text !== undefined) { e.textContent = text; } return e; };
    var AI = window.Open_Earth_AI = { el: el };
    var earth; // does the server know Open Earth's tools? unknown until it answers
    var me = read(KEY), use = { hour: { percent: 0, resetsAt: 0 }, week: { percent: 0, resetsAt: 0 } }, updated = 0;
    if (!me || !me.key) { me = null; }
    var changed = function () { document.dispatchEvent(new CustomEvent('Open_Earth_AI_Key')); };

    // ================= the server =================
    var send = async function (key, method, path, body, signal) {
        var r, d = {}, x;
        if (body) { body = Object.assign({ app: 'earth' }, body); }
        try { r = await fetch(SERVER + path + (method === 'GET' ? '?app=earth' : ''), { method: method, signal: signal, headers: { authorization: 'Key ' + key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); }
        catch (e) { if (signal && signal.aborted) { throw e; } x = new Error('The AI can\u2019t be reached. Check the internet and try again.'); x.code = 'offline'; throw x; }
        if (r.ok) { return r; }
        try { d = (await r.json()).error || {}; } catch (e) { /* not from our server */ }
        x = new Error(d.code === 'limit' ? 'You have used up your AI usage for now.' : d.message || 'The AI had a problem. Try again.'); x.code = d.code || 'server'; x.usage = d.usage; throw x;
    };
    var api = async function (method, path, body, signal) {
        if (!me) { throw new Error('Enter your Pro key first.'); }
        var key = me.key;
        try { return await send(key, method, path, body, signal); }
        catch (e) {
            if (e.usage) { sync(e.usage); }
            if (e.code === 'key' && me && me.key === key) { dropKey(e.message); }
            throw e;
        }
    };
    var setKey = async function (text) { // kept only when the server knows it and its account has Pro
        var key = String(text || '').replace(/[^\w-]+/g, '').toUpperCase();
        if (/^XUAN/.test(key)) { throw new Error('That is a key for Xuan CAD. Open Earth needs its own key, from Open Earth Pro.'); }
        if (key.replace(/^EARTH|-/g, '').length !== 25) { throw new Error('That is not a whole Pro key. It looks like EARTH-A1B2C-\u2026 with five groups after EARTH.'); }
        var d = await (await send(key, 'GET', '/usage')).json();
        if (!d.plan || !d.plan.pro) { throw new Error(/past_due|unpaid/.test(d.plan && d.plan.status) ? 'This key is right, but the last Pro payment did not go through.' : 'This key is right, but its Pro plan has ended.'); }
        earth = (d.sold || []).indexOf('earth') >= 0; me = { key: key }; whyNot = ''; keep(KEY, me); sync(d.usage); changed();
    };
    var whyNot = ''; // why the saved key was taken out, if the server refused it
    var dropKey = function (why) { whyNot = typeof why === 'string' ? why : ''; me = null; keep(KEY, null); sync({ hour: { percent: 0, resetsAt: 0 }, week: { percent: 0, resetsAt: 0 } }); updated = 0; changed(); };
    AI.hasKey = function () { return !!me; };
    AI.keyForm = function (why, done) {
        var f = el('form', 'Key_Form'), row = el('div', 'Key_Row'), i = el('input', 'Key_Input'), b = el('button', 'Small_Button Main_Button', 'Confirm'), say = el('p', 'Key_Say');
        i.type = 'text'; i.placeholder = 'EARTH-'; i.maxLength = 60; i.autocomplete = 'off'; i.spellcheck = false; i.setAttribute('autocapitalize', 'characters'); i.setAttribute('aria-label', 'Pro key');
        b.type = 'submit'; say.setAttribute('role', 'status');
        i.addEventListener('keydown', function (e) { e.stopPropagation(); });
        if (whyNot) { f.appendChild(el('p', 'Key_Why', whyNot)); } f.appendChild(el('p', '', why)); row.appendChild(i); row.appendChild(b); f.appendChild(row); f.appendChild(say);
        f.addEventListener('submit', async function (e) {
            e.preventDefault(); if (b.disabled) { return; }
            b.disabled = true; say.className = 'Key_Say'; say.textContent = 'Checking your key\u2026';
            try { await setKey(i.value); i.blur(); if (done) { done(); } } catch (x) { say.className = 'Key_Say Bad'; say.textContent = x.message; }
            b.disabled = false;
        });
        return f;
    };

    // one streamed answer: its blocks, and why it stopped. ui (chat.js) gets the pieces as they come
    var listen = async function (r, ui) {
        var tell = function (name, a, b) { if (ui && ui[name]) { ui[name](a, b); } };
        var rd = r.body.getReader(), dec = new TextDecoder(), buf = '', out = { content: [], stop: null, box: null }, json = {}, over = false, n, i;
        var take = function (d) {
            var b = out.content[d.index], x = d.delta;
            if (d.type === 'content_block_start') { b = out.content[d.index] = d.content_block; if (/tool_use$/.test(b.type)) { json[d.index] = ''; } tell('start', b); }
            else if (d.type === 'content_block_delta' && b) {
                if (x.type === 'text_delta') { b.text += x.text; tell('text', x.text); }
                else if (x.type === 'input_json_delta') { json[d.index] = (json[d.index] || '') + x.partial_json; }
                else if (x.type === 'thinking_delta') { b.thinking = (b.thinking || '') + (x.thinking || ''); }
                else if (x.type === 'signature_delta') { b.signature = (b.signature || '') + x.signature; }
                else if (x.type === 'citations_delta') { (b.citations = b.citations || []).push(x.citation); tell('cite', x.citation); }
            }
            else if (d.type === 'content_block_stop' && b && json[d.index] !== undefined) { if (json[d.index]) { try { b.input = JSON.parse(json[d.index]); } catch (e) { b.input = {}; out.broken = true; } } tell('ready', b); }
            else if (d.type === 'message_start') { var u = d.message.usage || {}; out.tokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); if (d.message.container) { out.box = d.message.container.id; } }
            else if (d.type === 'message_delta') { if (x.stop_reason) { out.stop = x.stop_reason; } if (x.container) { out.box = x.container.id; } }
            else if (d.type === 'message_stop') { over = true; }
            else if (d.type === 'error') { throw new Error(d.error && d.error.type === 'edge' ? d.error.message : 'Claude had a problem. Try again.'); }
        };
        while (!(n = await rd.read()).done) {
            buf += dec.decode(n.value, { stream: true });
            while ((i = buf.indexOf('\n\n')) >= 0) {
                var ev = buf.slice(0, i), name = /^event: (.*)$/m.exec(ev), data = /^data: (.*)$/m.exec(ev); buf = buf.slice(i + 2);
                if (!data) { continue; }
                var d = JSON.parse(data[1]);
                if (name && name[1] === 'edge_usage') { sync(d); } else if (name && name[1] === 'edge_start') { out.model = d.model; tell('model', d.label); } else { take(d); }
            }
        }
        if (!over) { throw new Error('The connection was lost.'); }
        out.content = out.content.filter(function (b) { return b && !(b.type === 'text' && !b.text); });
        return out;
    };
    // one question with web search: { text, urls } with every web address that the search really gave
    AI.lookup = async function (text, signal) {
        if (blocked()) { throw new Error('Your AI usage limit is reached. Try again later.'); }
        var messages = [{ role: 'user', content: [{ type: 'text', text: text }] }], said = '', urls = [], box, out;
        for (var i = 0; i < 6; i++) {
            out = await listen(await api('POST', '/chat', { messages: messages, model: 'sonnet', caps: [], container: box }, signal)); box = out.box || box;
            out.content.forEach(function (b) {
                if (b.type === 'text') { said += b.text; (b.citations || []).forEach(function (c) { if (c.url) { urls.push(c.url); } }); }
                else if (/_result$/.test(b.type)) { urls = urls.concat(JSON.stringify(b).match(/https?:\/\/[^\s"'\\<>)]+/g) || []); }
            });
            if (out.stop === 'refusal') { throw new Error('The AI can\u2019t help with that one.'); }
            if (out.stop !== 'pause_turn') { return { text: said, urls: urls }; }
            messages = messages.concat([{ role: 'assistant', content: out.content }]);
        }
        throw new Error('The search took too long. Try again.');
    };

    // ================= usage =================
    var sync = function (s) {
        ['hour', 'week'].forEach(function (k) { if (s && s[k]) { use[k] = { percent: +s[k].percent || 0, resetsAt: +s[k].resetsAt || 0 }; } });
        updated = Date.now(); keep(USE, use); paint();
    };
    var get = function (k) { return use[k].resetsAt <= Date.now() ? { percent: 0, resetsAt: 0 } : { percent: Math.max(0, Math.min(100, use[k].percent)), resetsAt: use[k].resetsAt }; };
    var blocked = function () { return get('hour').percent >= 100 || get('week').percent >= 100; };
    var refresh = function () { return me ? api('GET', '/usage').then(function (r) { return r.json(); }).then(function (d) { earth = (d.sold || []).indexOf('earth') >= 0; sync(d.usage); }).catch(function () { paint(); }) : Promise.resolve(); };
    var level = function (p) { return p >= 100 ? ' Full' : p >= 80 ? ' High' : ''; }, shown = function (p) { return p > 0 && p < 1 ? '<1' : String(Math.floor(p)); };
    var resets = function (k, u) {
        if (!u.resetsAt) { return 'Starts when you use the AI'; }
        if (k === 'week') { return 'Resets ' + new Date(u.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); }
        var m = Math.max(1, Math.ceil((u.resetsAt - Date.now()) / 60000)), hr = Math.floor(m / 60);
        return 'Resets in ' + (hr ? hr + ' hr ' : '') + (m % 60 || !hr ? m % 60 + ' min' : '');
    };
    var paint = function () {
        var hour = get('hour'), week = get('week'), foot = back.querySelector('.Usage_Updated');
        button.className = 'Status_Button Usage_Button' + level(Math.max(hour.percent, week.percent));
        button.title = me ? 'AI usage: session ' + shown(hour.percent) + '%, week ' + shown(week.percent) + '%' : 'AI usage';
        if (back.hidden || !foot) { return; }
        [['hour', hour], ['week', week]].forEach(function (x) {
            var r = back.querySelector('[data-k=' + x[0] + ']'), u = x[1], bar = r.querySelector('.Usage_Bar');
            r.className = 'Usage_Row' + level(u.percent);
            r.querySelector('.Usage_Reset').textContent = resets(x[0], u);
            r.querySelector('.Usage_Pct').textContent = shown(u.percent) + '% used';
            bar.setAttribute('aria-valuenow', String(Math.floor(u.percent))); bar.firstChild.style.width = u.percent + '%';
        });
        var m = Math.floor((Date.now() - updated) / 60000);
        foot.textContent = !updated ? '' : 'Last updated: ' + (m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.floor(m / 60) + ' hr ago');
    };
    var row = function (k, name) {
        var r = el('div', 'Usage_Row'), l = el('div', 'Usage_Label'), b = el('div', 'Usage_Bar');
        r.dataset.k = k; l.appendChild(el('b', '', name)); l.appendChild(el('span', 'Usage_Reset'));
        b.setAttribute('role', 'progressbar'); b.setAttribute('aria-label', name); b.setAttribute('aria-valuemin', '0'); b.setAttribute('aria-valuemax', '100'); b.appendChild(el('span'));
        r.appendChild(l); r.appendChild(b); r.appendChild(el('span', 'Usage_Pct')); return r;
    };
    var iconButton = function (name, path, fn) { var b = el('button', 'Icon_Button'); b.title = name; b.setAttribute('aria-label', name); b.innerHTML = '<svg viewBox="0 0 24 24">' + path + '</svg>'; b.addEventListener('click', fn); return b; };
    var draw = function () {
        var box = el('div', 'Usage_Box'), head = el('div', 'Usage_Head'), foot = el('div', 'Usage_Foot'), out;
        box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'AI usage');
        head.appendChild(el('h3', '', 'AI usage')); head.appendChild(iconButton('Close', '<path d="M6 6l12 12M18 6L6 18"/>', function () { AI.close(); })); box.appendChild(head);
        box.appendChild(el('h4', '', 'Hourly usage')); box.appendChild(row('hour', 'Current session')); box.appendChild(el('div', 'Usage_Line'));
        box.appendChild(el('h4', '', 'Weekly usage')); box.appendChild(row('week', 'All AI')); box.appendChild(el('div', 'Usage_Line'));
        if (me) {
            box.appendChild(el('p', 'Usage_Note', 'The AI chat and price estimates count. The buttons that clear land do not.'));
            out = el('button', 'Small_Button', 'Remove Pro key (ends in ' + me.key.slice(-5) + ')'); out.addEventListener('click', dropKey);
            foot.appendChild(el('span', 'Usage_Updated')); foot.appendChild(iconButton('Refresh', '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 3.5v4.3h-4.3"/>', refresh));
            box.appendChild(foot); box.appendChild(out);
        } else {
            box.appendChild(AI.keyForm('Enter your Pro key to see your usage. It comes with Open Earth Pro: you find it on our website, on the Open Earth page.'));
            box.appendChild(el('span', 'Usage_Updated'));
        }
        back.innerHTML = ''; back.appendChild(box); paint();
    };
    // for the chat (chat.js)
    AI.api = api; AI.listen = listen; AI.blocked = blocked; AI.refresh = refresh; AI.dropKey = dropKey;
    AI.knowsEarth = function () { return earth; }; AI.keyEnd = function () { return me ? me.key.slice(-5) : ''; };
    AI.open = function () { back.hidden = false; draw(); refresh(); };
    AI.close = function () { var was = !back.hidden; back.hidden = true; return was; };
    document.addEventListener('Open_Earth_AI_Key', function () { if (!back.hidden) { draw(); } });
    back.addEventListener('pointerdown', function (e) { if (e.target === back) { AI.close(); } });
    window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !back.hidden) { e.preventDefault(); e.stopImmediatePropagation(); AI.close(); } }, true);
    button.addEventListener('click', function () { this.blur(); AI.open(); });
    var last = read(USE); if (me && last && last.hour && last.week) { use = last; }
    paint(); refresh();
    setInterval(paint, 30000); // a limit that resets clears by itself
})();
