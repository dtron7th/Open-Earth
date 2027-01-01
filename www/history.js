/* Open Earth - undo and redo (the two arrows in the title bar, Ctrl + Z and Ctrl + Y).
   Every part of the app that can be edited (fields.js, clear.js, price.js, buy.js) registers itself here with a way to copy what it holds and to put a
   copy back. After an edit it calls note() with a name for it. Changes the app makes by itself, and selecting, call note() without a name:
   they are no steps of their own. The steps are kept until the app closes. */
(function () {
    'use strict';
    var MOST = 100, parts = {}, now = {}, done = [], undone = [], working = false;
    var undoButton = document.querySelector('.Undo_Button'), redoButton = document.querySelector('.Redo_Button');
    var say = function (t) { var o = window.Sozin_Open_Earth; if (o) { o.tools.say(t, 2500); } };
    var paint = function () {
        [[undoButton, done, 'Undo'], [redoButton, undone, 'Redo']].forEach(function (x) {
            var last = x[1][x[1].length - 1]; x[0].disabled = !last; x[0].title = x[2] + (last ? ': ' + last.name : '') + (x[2] === 'Undo' ? ' (Ctrl + Z)' : ' (Ctrl + Y)');
        });
    };
    var step = function (from, to, word) {
        var s = from[from.length - 1]; if (!s || working) { return; }
        var part = parts[s.part], here = part.copy();
        if (part.busy && part.busy()) { return; } // a corner is being dragged
        from.pop(); working = true;
        try { part.put(s.state); } finally { working = false; }
        to.push({ part: s.part, name: s.name, state: here, joined: s.joined }); now[s.part] = part.copy();
        paint(); say(word + ': ' + s.name);
    };
    var H = window.Open_Earth_History = {
        add: function (name, part) { parts[name] = part; now[name] = part.copy(); },
        // group: edits of the same group shortly after each other are one step (dragging the color bar)
        note: function (name, edit, group) {
            if (working) { return; }
            var part = parts[name], last = done[done.length - 1], t = Date.now(), was = now[name];
            if (!part || (part.busy && part.busy())) { return; }
            now[name] = part.copy();
            if (!edit || (part.same && part.same(was, now[name]))) { return; }
            undone = [];
            if (group && last && last.group === group && t - last.at < 1200) { last.at = t; } else { done.push({ part: name, name: edit, state: was, group: group, at: t }); if (done.length > MOST) { done.shift(); } }
            paint();
        },
        // a joined step is undone and redone together with the one before it
        undo: function () { var s, n; do { s = H.top(); n = done.length; step(done, undone, 'Undone'); } while (s && s.joined && done.length < n); },
        redo: function () { var n; do { n = undone.length; step(undone, done, 'Redone'); } while (undone.length < n && undone.length && undone[undone.length - 1].joined); },
        join: function () { var s = H.top(); if (s && done.length > 1) { s.joined = true; } },
        top: function () { return done[done.length - 1] || null; } // the newest step: chat.js undoes what one answer did
    };
    undoButton.addEventListener('click', function () { this.blur(); H.undo(); });
    redoButton.addEventListener('click', function () { this.blur(); H.redo(); });
    window.addEventListener('keydown', function (e) {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || /INPUT|TEXTAREA/.test(e.target && e.target.tagName)) { return; } // a text box has its own undo
        var k = e.key.toLowerCase(), redo = k === 'y' || (k === 'z' && e.shiftKey); if (k !== 'z' && !redo) { return; }
        e.preventDefault(); e.stopImmediatePropagation(); if (redo) { H.redo(); } else { H.undo(); }
    }, true);
    paint();
})();
