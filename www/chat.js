/* Open Earth - the AI chat in the right panel, powered by Claude. The same as Xuan AI in Xuan CAD, but it works on the map.
   The chat goes to the shared server (ai.js), which holds the Claude key and the usage limits. Claude answers with words and with tool calls;
   the tools run here on the map (ai-tools.js, build.js), and their results go back until it is done. */
(function () {
    'use strict';
    var AI = window.Open_Earth_AI, T = window.Open_Earth_Tools, H = window.Open_Earth_History, root = document.querySelector('.AI_Root'), panel = document.querySelector('.Agent');
    var store = { get: function (k) { try { return localStorage.getItem('Open_Earth_AI_' + k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem('Open_Earth_AI_' + k, v); } catch (e) { /* storage is off */ } } };
    var say = function (t, ms) { var o = window.Sozin_Open_Earth; if (o) { o.tools.say(t, ms || 3500); } };
    var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var h = function (tag, a, kids) { // one element with its attributes and children
        var e = document.createElement(tag); a = a || {};
        Object.keys(a).forEach(function (k) { var v = a[k]; if (k === 'text') { e.textContent = v; } else if (k === 'html') { e.innerHTML = v; } else if (k.slice(0, 2) === 'on') { e.addEventListener(k.slice(2), v); } else if (v === true) { e.setAttribute(k, ''); } else if (v !== false && v !== undefined) { e.setAttribute(k, v); } });
        (kids || []).forEach(function (c) { if (c) { e.appendChild(c); } }); return e;
    };
    var ICON = { send: '<path d="M12 19V5M5 12l7-7 7 7"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>', plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>' };
    var icon = function (n) { return '<svg viewBox="0 0 24 24">' + ICON[n] + '</svg>'; };
    var btn = function (n, title, fn, cls) { return h('button', { class: cls || 'Icon_Button', type: 'button', title: title, 'aria-label': title, html: icon(n), onclick: fn }); };

    // ================= Markdown (only what Claude is asked to use; everything is escaped first) =================
    var CITE = /\u0001(\d+)\u0002/g;
    function inline(s, src) {
        var codes = [];
        s = s.replace(/`([^`\n]+)`/g, function (m, c) { codes.push(c); return '\u0003' + (codes.length - 1) + '\u0003'; });
        s = esc(s).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
            .replace(/\*\*([^\n]+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^\s*][^*\n]*?)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
        s = s.replace(CITE, function (m, n) { var c = src[n - 1]; return c ? '<a class="AI_Cite" href="' + esc(c.url) + '" title="' + esc(c.title || c.url) + '" target="_blank" rel="noopener noreferrer">' + n + '</a>' : ''; });
        return s.replace(/\u0003(\d+)\u0003/g, function (m, n) { return '<code>' + esc(codes[n]) + '</code>'; });
    }
    function markdown(text, src) {
        var L = text.replace(/\r/g, '').split('\n'), out = '', i = 0, cells = function (l) { return l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(function (c) { return c.trim().replace(/\\\|/g, '|'); }); };
        while (i < L.length) {
            var l = L[i], m;
            if (/^\s*```/.test(l)) { var code = []; i++; while (i < L.length && !/^\s*```/.test(L[i])) code.push(L[i++]); i++; out += '<pre>' + esc(code.join('\n')) + '</pre>'; continue; }
            if ((m = /^(#{1,6})\s+(.*)/.exec(l))) { out += '<h4>' + inline(m[2], src) + '</h4>'; i++; continue; }
            if (/\|/.test(l) && i + 1 < L.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(L[i + 1]) && /-/.test(L[i + 1])) {
                var head = cells(l), rows = ''; i += 2;
                while (i < L.length && /\|/.test(L[i]) && L[i].trim()) { rows += '<tr>' + cells(L[i]).map(function (c) { return '<td' + (/^[^a-z]*\d[\d.,\s–-]*[^\s\d]{0,4}$/i.test(c) ? ' class="Num"' : '') + '>' + inline(c, src) + '</td>'; }).join('') + '</tr>'; i++; }
                out += '<div class="AI_Table"><table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c, src) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table></div>'; continue;
            }
            if ((m = /^\s*([-*•]|\d+[.)])\s+/.exec(l))) {
                var num = /\d/.test(m[1]), items = '', re = /^(\s*)([-*•]|\d+[.)])\s+(.*)/, start = parseInt(m[1], 10);
                while (i < L.length && (m = re.exec(L[i])) && (/\d/.test(m[2]) === num || m[1].length > 1)) { var t = m[3], deep = m[1].length > 1; i++; while (i < L.length && /^\s{2,}\S/.test(L[i]) && !re.test(L[i])) t += ' ' + L[i++].trim(); items += '<li' + (deep ? ' class="Deep"' : '') + '>' + inline(t, src) + '</li>'; }
                out += num ? '<ol start="' + (start || 1) + '">' + items + '</ol>' : '<ul>' + items + '</ul>'; continue;
            }
            if (/^\s*([-*_])\1{2,}\s*$/.test(l)) { out += '<hr>'; i++; continue; }
            if (!l.trim()) { i++; continue; }
            var p = []; do { p.push(L[i++]); } while (i < L.length && L[i].trim() && !/^(\s*```|#{1,6}\s|\s*([-*•]|\d+[.)])\s)/.test(L[i]) && !(/\|/.test(L[i]) && /^\s*\|?\s*:?-{2,}/.test(L[i + 1] || '')));
            out += '<p>' + p.map(function (x) { return inline(x, src); }).join('<br>') + '</p>';
        }
        return out;
    }

    // ================= the conversation =================
    var turns = [], container = null, busy = null, lastTokens = 0, photos = [], loading = 0, batch = 0, pasteT = 0, MAX_PICS = 4, view = {};
    // turns: [{ messages: [...as Claude needs them...], said: what the person wrote, answer: Claude's words }]
    var history = function () { return turns.reduce(function (a, t) { return a.concat(t.messages); }, []); };
    // a finished turn as plain words: for turns that were cut short, and to shorten a long chat. Claude can read the map again
    var plain = function (t, note) {
        var a = (t.answer || '').replace(CITE, '').trim(); if (note) { a += (a ? '\n\n' : '') + '[' + note + ']'; }
        t.messages = [{ role: 'user', content: [{ type: 'text', text: t.said }] }, { role: 'assistant', content: [{ type: 'text', text: a || '[Done.]' }] }];
    };
    var pictures = function () { return JSON.stringify(history()).split('"type":"image"').length - 1; };
    var stop = function () { if (busy) { busy.abort(); } };
    var newChat = function () { stop(); turns = []; container = null; lastTokens = 0; photos = []; loading = 0; batch++; if (view.log) { view.log.innerHTML = ''; hello(); showPhotos(); } };

    var ask = async function (text) {
        text = (text || '').trim(); if (busy || loading || (!text && !photos.length)) { return; }
        if (AI.blocked()) { AI.open(); return; }
        if (lastTokens > 120000) { turns = turns.slice(-12); turns.forEach(function (t) { plain(t); }); container = null; }
        var ctl = new AbortController(), pics = photos, before = H.top(), last = before; busy = ctl; photos = []; showPhotos();
        // the server takes 30 pictures in one chat: the oldest turns that have some become plain words first
        for (var old = 0; old < turns.length && pictures() + pics.length > 18; old++) { plain(turns[old]); }
        var turn = { said: text || (pics.length > 1 ? 'Look at these pictures.' : 'Look at this picture.'), answer: '', messages: [] }, ui = bubble(turn, pics), model = store.get('Model') || 'auto', steps = 0, again = false, note = null, mine = true;
        var content = [{ type: 'text', text: '<open_earth_context>' + JSON.stringify(T.context()) + '</open_earth_context>' }];
        pics.forEach(function (p) { content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.split(',')[1] } }); }); content.push({ type: 'text', text: turn.said });
        turn.messages.push({ role: 'user', content: content }); turns.push(turn); T.edited = false; setBusy(true);
        try {
            if (AI.knowsEarth() !== true) { await AI.refresh(); } // the server tells which apps it knows
            if (ctl.signal.aborted) { throw new Error('stopped'); }
            if (AI.knowsEarth() === undefined) { throw new Error('The AI can’t be reached. Check the internet and try again.'); }
            if (!AI.knowsEarth()) { throw new Error('The AI chat is not switched on for Open Earth yet. Try again later.'); }
            for (;;) {
                if (++steps > 40) { note = 'Stopped after 40 steps.'; ui.note('That was a lot of steps, so I stopped here. Say “continue” to go on.'); break; }
                var r;
                try { r = await AI.api('POST', '/chat', { app: 'earth', messages: history(), model: model, caps: T.names, container: container || undefined }, ctl.signal); }
                catch (e) {
                    if (e.code === 'busy' && steps === 1 && !again) { again = true; steps--; await new Promise(function (z) { setTimeout(z, 1500); }); if (ctl.signal.aborted) { throw e; } continue; }
                    if (e.code === 'history' && steps === 1 && turns.length > 1 && !again) { again = true; steps--; turns.slice(0, -1).forEach(function (t) { plain(t); }); container = null; continue; }
                    throw e;
                }
                var out = await AI.listen(r, ui), calls = out.content.filter(function (b) { return b.type === 'tool_use'; });
                if (out.model) { model = out.model; } if (out.box) { container = out.box; } if (out.tokens) { lastTokens = out.tokens; } // the same model for the whole turn
                if (!out.content.length) { out.content.push({ type: 'text', text: '[Done.]' }); }
                if (out.stop === 'refusal') { note = 'Declined.'; if (!turn.answer) { ui.note('The AI can’t help with that one.'); } break; }
                if (out.stop === 'max_tokens' || out.stop === 'model_context_window_exceeded' || out.broken) { note = 'This answer was cut off because it was too long.'; ui.note('That was too much for one answer and got cut off. Say “continue”, or ask for it in smaller parts.'); break; }
                turn.messages.push({ role: 'assistant', content: out.content });
                if (out.stop === 'pause_turn') { continue; } if (!calls.length) { break; }
                var results = [];
                for (var k = 0; k < calls.length; k++) {
                    if (ctl.signal.aborted) { throw new Error('stopped'); }
                    if (H.top() !== last) { mine = false; } // the person edited in the meantime: no "Undo changes" that would take that along
                    var res = await T.run(calls[k].name, calls[k].input, ctl.signal); last = H.top();
                    ui.done(calls[k], res); results.push(Object.assign({ type: 'tool_result', tool_use_id: calls[k].id }, res));
                }
                if (ctl.signal.aborted) { throw new Error('stopped'); }
                turn.messages.push({ role: 'user', content: results });
            }
        } catch (e) {
            if (ctl.signal.aborted) { note = 'The person stopped this answer.'; ui.note('Stopped.'); }
            else { console.warn('Open Earth: AI', e); note = 'This answer was interrupted.'; ui.note(e.message, e.code === 'limit' ? ['See usage', AI.open] : null); if (e.code === 'history') { container = null; } }
        }
        if (note) { plain(turn, note + (T.edited ? ' Changes already made are still on the map.' : '')); }
        if (busy === ctl) { busy = null; setBusy(false); }
        ui.end(T.edited && mine && H.top() === last && last !== before ? { from: before, to: H.top() } : null);
    };

    // ================= the panel =================
    var render = function () {
        root.innerHTML = ''; view = {}; document.querySelector('.AI_New').hidden = !AI.hasKey();
        if (AI.hasKey()) { chatPage(); return; }
        // Google Play: an app may say where the key is from, but must not link to the shop or sell it here another way
        root.appendChild(h('div', { class: 'AI_Sign' }, [h('h3', { text: 'Build with AI' }), AI.keyForm('Describe a house, a street or a whole neighborhood, and Claude builds it on the map. Enter your Pro key: it is the same key as in Xuan CAD, and you find it on our website, on the Xuan CAD page.'),
            h('p', { class: 'AI_Fine', text: 'When you send a message, it goes to Claude (made by Anthropic) with the place on the map, the area you selected and what was built. AI can make mistakes: check important work.' })]));
    };
    var chatPage = function () {
        view.log = h('div', { class: 'AI_Log' }); view.pic = h('div', { class: 'AI_Pic', hidden: true });
        view.text = h('textarea', { class: 'AI_Text', rows: '2', placeholder: 'Describe what to build, or ask anything…', 'aria-label': 'Message the AI' });
        view.text.addEventListener('keydown', function (e) {
            e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
            // Android gives no paste event at all when only a picture was copied, so look a moment after Ctrl + V
            if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'v') { clearTimeout(pasteT); pasteT = setTimeout(function () { pastePicture(true); }, 250); }
        });
        view.text.addEventListener('paste', onPaste); view.text.addEventListener('input', grow);
        view.send = btn('send', 'Send', function () { if (busy) { stop(); } else { submit(); } }, 'AI_Send');
        var file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true }); file.addEventListener('change', function () { addFiles(file.files); file.value = ''; });
        var model = h('select', { class: 'AI_Model', title: 'Which Claude model answers', 'aria-label': 'Claude model' }, [['auto', 'Auto'], ['sonnet', 'Sonnet 5.6 · fast'], ['opus', 'Opus 5.6 · deep']].map(function (m) { return h('option', { value: m[0], text: m[1] }); }));
        model.value = store.get('Model') || 'auto'; model.addEventListener('change', function () { store.set('Model', model.value); });
        root.appendChild(view.log); root.appendChild(h('div', { class: 'AI_Compose' }, [view.pic, view.text, h('div', { class: 'AI_Tools' }, [file, btn('plus', 'Add pictures', function () { file.click(); }), model, h('span', { class: 'AI_Gap' }), view.send])]));
        hello(); setBusy(!!busy); showPhotos();
    };
    var submit = function () { var t = view.text.value; if (busy || loading || (!t.trim() && !photos.length)) { return; } if (AI.blocked()) { AI.open(); return; } view.text.value = ''; grow(); ask(t); };
    var grow = function () { view.text.style.height = 'auto'; view.text.style.height = Math.min(140, view.text.scrollHeight + 2) + 'px'; };
    var setBusy = function (on) { if (!view.send) { return; } view.send.innerHTML = icon(on ? 'stop' : 'send'); view.send.title = on ? 'Stop' : 'Send'; view.send.setAttribute('aria-label', view.send.title); view.send.classList.toggle('Stop', on); };
    // ----- pictures: from the + button, pasted, or dropped on the chat -----
    var addFiles = function (list) { Array.prototype.slice.call(list || []).filter(function (f) { return /^image\//.test(f.type); }).forEach(function (f) { var url = URL.createObjectURL(f); addPicture(url, function () { URL.revokeObjectURL(url); }); }); };
    var addPicture = function (src, done) {
        if (photos.length + loading >= MAX_PICS) { if (done) { done(); } say('You can add up to ' + MAX_PICS + ' pictures to a message'); return; }
        var im = new Image(), mine = batch, end = function () { if (mine === batch) { loading--; } if (done) { done(); } }; loading++;
        im.onload = function () {
            var k = Math.min(1, 1500 / Math.max(im.width, im.height)), c = document.createElement('canvas'), x; c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
            x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); end(); if (mine === batch) { photos.push(c.toDataURL('image/jpeg', 0.85)); showPhotos(); }
        };
        im.onerror = function () { end(); say('That picture could not be opened'); }; im.src = src;
    };
    // Android does not hand copied pictures to a web page, so the app reads them (ClipImagePlugin.java); quiet: say nothing when there is none
    var pastePicture = async function (quiet) {
        var Cap = window.Capacitor, P = Cap && Cap.isNativePlatform && Cap.isNativePlatform() && Cap.Plugins && Cap.Plugins.ClipImage, none = 'Copy a picture first, then paste it here';
        try { if (P) { var r = await P.read(); if (r.data) { addPicture(r.data); return; } } } catch (e) { none = 'That picture could not be opened'; }
        if (!quiet) { say(none); }
    };
    var onPaste = function (e) {
        clearTimeout(pasteT); var d = e.clipboardData, files = d ? Array.prototype.filter.call(d.files, function (f) { return /^image\//.test(f.type); }) : [];
        if (d && d.getData('text/plain')) { return; } // words, also when they come with a picture of themselves (Word, Excel)
        e.preventDefault(); if (files.length) { addFiles(files); } else { pastePicture(); }
    };
    var showPhotos = function () { if (!view.pic) { return; } view.pic.hidden = !photos.length; view.pic.innerHTML = ''; photos.forEach(function (p) { view.pic.appendChild(h('div', { class: 'AI_Pic_One' }, [h('img', { src: p, alt: 'Your picture' }), btn('close', 'Remove the picture', function () { photos = photos.filter(function (x) { return x !== p; }); showPhotos(); })])); }); };
    var hasFiles = function (e) { return !!view.pic && !!e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') >= 0; };
    root.addEventListener('dragover', function (e) { if (hasFiles(e)) { e.preventDefault(); } });
    root.addEventListener('drop', function (e) { if (hasFiles(e)) { e.preventDefault(); addFiles(e.dataTransfer.files); } });
    var IDEAS = [['Build a house', 'Build a two-story house with a garage, a driveway and a few trees on the selected area'], ['Office block', 'Build a modern 8-story office building with shops on the ground floor on the selected area'], ['New neighborhood', 'Lay out a small neighborhood on the selected area: streets, sidewalks, about 20 different houses and trees'], ['What fits here?', 'What could I build on the selected area? Give me three options with their sizes'], ['Cost to build', 'Estimate what it would cost to build what is on the selected area now']];
    var hello = function () { view.log.appendChild(h('div', { class: 'AI_Hello' }, [h('b', { text: 'What do you want to build?' }), h('div', { class: 'AI_Chips' }, IDEAS.map(function (x) { return h('button', { class: 'AI_Chip', type: 'button', text: x[0], title: x[1], onclick: function () { view.text.value = x[1]; grow(); view.text.focus(); } }); })), h('p', { class: 'AI_Fine', text: 'Select land with the Fields button first, or go to an open place.' })])); };
    var stick = true, bottom = function (force) { if (view.log && (force || stick)) { view.log.scrollTop = view.log.scrollHeight; } };
    var copy = function (t, b) { navigator.clipboard.writeText(t).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1500); }, function () { say('Copying is blocked here'); }); };

    // one question and its answer in the log
    var bubble = function (turn, pics) {
        var log = view.log, hi = log.querySelector('.AI_Hello'); if (hi) { hi.remove(); }
        log.onscroll = function () { stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40; }; stick = true;
        log.appendChild(h('div', { class: 'AI_Me' }, pics.map(function (p) { return h('img', { src: p, alt: 'Your picture' }); }).concat(h('div', { text: turn.said }))));
        var box = h('div', { class: 'AI_Bot' }), wait = h('div', { class: 'AI_Wait', role: 'status' }, [h('i'), h('span', { text: 'Thinking…' })]), cur = null, raf = 0, src = [], steps = {}, who = ''; box.appendChild(wait); log.appendChild(box); bottom(true);
        var paint = function () { raf = 0; if (cur) { cur.el.innerHTML = markdown(cur.text, src); bottom(); } }, flush = function () { if (raf) { cancelAnimationFrame(raf); paint(); } };
        var put = function (e) { box.insertBefore(e, wait); bottom(); }, tell = function (t) { wait.hidden = !t; if (t) { wait.lastChild.textContent = t; } bottom(); };
        var row = function (b) { var l = T.label(b.name, b.input), s = steps[b.id]; if (!s) { flush(); cur = null; s = steps[b.id] = h('div', { class: 'AI_Step' }, [h('i'), h('span')]); put(s); } s.lastChild.textContent = l[0]; return s; };
        return {
            model: function (l) { who = l; },
            start: function (b) {
                if (/thinking$/.test(b.type)) { tell('Thinking…'); }
                else if (/^(server_)?tool_use$/.test(b.type)) { tell(''); row(b); }
                else if (/_tool_result$/.test(b.type)) { var s = steps[b.tool_use_id], bad = b.content && /_error$/.test(b.content.type || ''); if (s) { s.className = 'AI_Step ' + (bad ? 'Bad' : 'Ok'); if (s.dataset.after) { s.lastChild.textContent = s.dataset.after; } } tell('Thinking…'); }
                else if (b.type === 'text' && b.text) { this.text(b.text); }
            },
            text: function (t) { tell(''); if (!cur) { cur = { text: '', el: h('div', { class: 'AI_Md' }) }; put(cur.el); if (turn.answer) { turn.answer += '\n\n'; } } cur.text += t; turn.answer += t; if (!raf) { raf = requestAnimationFrame(paint); } },
            cite: function (c) {
                if (!c || !/^https?:\/\//.test(c.url || '') || !cur) { return; } var n = src.findIndex(function (s) { return s.url === c.url; }) + 1; if (!n) { src.push({ url: c.url, title: c.title }); n = src.length; }
                var mark = '\u0001' + n + '\u0002'; if (cur.text.slice(-mark.length) !== mark) { cur.text += mark; turn.answer += mark; } if (!raf) { raf = requestAnimationFrame(paint); }
            },
            ready: function (b) { if (/^(server_)?tool_use$/.test(b.type)) { row(b).dataset.after = T.label(b.name, b.input)[1]; } },
            done: function (b, r) { var s = steps[b.id]; if (s) { s.className = 'AI_Step ' + (r.is_error ? 'Bad' : 'Ok'); s.lastChild.textContent = r.is_error ? 'Trying another way' : s.dataset.after; if (r.is_error) { s.title = String(r.content); } } tell('Thinking…'); },
            note: function (t, act) { flush(); cur = null; put(h('div', { class: 'AI_Note' }, [h('span', { text: t }), act ? h('button', { class: 'AI_Link', type: 'button', text: act[0], onclick: act[1] }) : null])); },
            end: function (change) {
                flush(); wait.remove(); Object.keys(steps).forEach(function (k) { if (!/Ok|Bad/.test(steps[k].className)) { steps[k].className = 'AI_Step Bad'; } });
                if (src.length) { box.appendChild(h('details', { class: 'AI_Src' }, [h('summary', { text: src.length + ' source' + (src.length > 1 ? 's' : '') })].concat(src.map(function (s, i) { return h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', text: (i + 1) + '. ' + (s.title || s.url) }); })))); }
                var acts = h('div', { class: 'AI_Acts' });
                if (change) { acts.appendChild(h('button', { class: 'AI_Link', type: 'button', text: 'Undo changes', onclick: function () {
                    if (H.top() !== change.to) { say('The map has changed since then. Use Undo to step back', 4500); return; }
                    for (var i = 0; i < 100 && H.top() && H.top() !== change.from; i++) { var was = H.top(); H.undo(); if (H.top() === was) { break; } } this.remove();
                } })); }
                if (turn.answer) {
                    acts.appendChild(h('button', { class: 'AI_Link', type: 'button', text: 'Copy', onclick: function () { copy(turn.answer.replace(CITE, ''), this); } }));
                    acts.appendChild(h('button', { class: 'AI_Link', type: 'button', text: 'Report', title: 'Tell Sozin-X about a wrong or harmful answer', onclick: async function () {
                        var b = this, why = (window.prompt('What is wrong with this answer?') || '').trim(); if (!why) { return; }
                        try { await AI.api('POST', '/report', { reason: why, answer: 'Open Earth: ' + turn.answer }); b.textContent = 'Reported'; b.disabled = true; } catch (e) { say(e.message); }
                    } }));
                }
                if (who) { acts.appendChild(h('span', { text: who })); } box.appendChild(acts); bottom();
            }
        };
    };

    // ================= start =================
    var wide = function (on) { panel.classList.toggle('AI_Wide', on); document.querySelector('.AI_Big').title = on ? 'Smaller' : 'Bigger'; };
    document.querySelector('.AI_New').addEventListener('click', function () { this.blur(); newChat(); });
    document.querySelector('.AI_Big').addEventListener('click', function () { this.blur(); var on = !panel.classList.contains('AI_Wide'); store.set('Wide', on ? '1' : ''); wide(on); });
    document.addEventListener('Open_Earth_AI_Key', function () { if (!AI.hasKey()) { newChat(); } render(); }); // the key was entered or removed, here or in another window
    wide(store.get('Wide') === '1'); render();
    window.Open_Earth_Chat = { ask: ask, stop: stop, newChat: newChat, focus: function () { window.Open_Earth_Shell.showRight(); var i = root.querySelector('textarea, input'); if (i) { i.focus(); } } };
})();
