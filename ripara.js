"use strict";
/* Se l'app non parte (pagina bianca), dopo qualche secondo propone di ripararla.
   Riparare cancella solo i file in memoria: token e dati sul telefono restano. */
setTimeout(function () {
  var corpo = document.getElementById("corpo");
  if (window.GE && window.GEVoce && corpo && corpo.children.length) return;
  var b = document.createElement("button");
  b.textContent = "L'app non si è avviata: tocca per ripararla";
  var s = b.style;
  s.position = "fixed"; s.left = "12px"; s.right = "12px"; s.top = "70px"; s.padding = "16px"; s.zIndex = "99";
  s.background = "#c0392b"; s.color = "#fff"; s.border = "0"; s.borderRadius = "10px"; s.fontSize = "16px";
  b.onclick = function () {
    var p = [];
    if (window.caches) p.push(caches.keys().then(function (k) { return Promise.all(k.map(function (x) { return caches.delete(x); })); }));
    if (navigator.serviceWorker) p.push(navigator.serviceWorker.getRegistrations().then(function (r) { return Promise.all(r.map(function (x) { return x.unregister(); })); }));
    Promise.all(p).then(function () { location.reload(); }, function () { location.reload(); });
  };
  document.body.appendChild(b);
}, 4000);
