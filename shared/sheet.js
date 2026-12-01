/*
  Shared behavior for the bottom menus ("sheets") in every lifeOS app.
  Each page has <div id="scrim"> and <div id="sheet">; the page opens a menu by adding the class "open"
  and closes it when the scrim is tapped. This file adds:
    1. Scrolling inside the menu scrolls only the menu (the page behind stays still).
    2. Pull the menu down to close it — it follows your finger and springs back if you let go early.
*/
(function () {
  const sheet = document.getElementById("sheet"), scrim = document.getElementById("scrim");
  if (!sheet || !scrim) return;

  const css = document.createElement("style");
  css.textContent = `
    #sheet { max-height: 88vh; max-height: 88dvh; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; touch-action: pan-y; }
    #sheet > * { flex-shrink: 0; } /* tall menus scroll instead of squashing their sections */
    #scrim { touch-action: none; }
    #sheet .grab { padding: 6px 0; box-sizing: content-box; background-clip: content-box; }
  `;
  document.head.appendChild(css);

  /* ---- 1. Keep the page behind still while a menu is open ---- */
  let lockedY = null;
  function lock() {
    if (lockedY !== null) return;
    lockedY = window.scrollY;
    Object.assign(document.body.style, { position: "fixed", top: `-${lockedY}px`, left: "0", right: "0", width: "100%" });
  }
  function unlock() {
    if (lockedY === null) return;
    const y = lockedY; lockedY = null;
    Object.assign(document.body.style, { position: "", top: "", left: "", right: "", width: "" });
    window.scrollTo(0, y);
  }
  new MutationObserver(() => (sheet.classList.contains("open") ? lock() : unlock()))
    .observe(sheet, { attributes: true, attributeFilter: ["class"] });

  /* ---- 2. Pull down to close ---- */
  let startY = 0, lastY = 0, lastT = 0, velocity = 0, dy = 0, dragging = false, tracking = false, fromTop = false;
  const close = () => scrim.click();

  sheet.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1 || e.target.closest("input[type=range], textarea, select")) { tracking = false; return; }
    const t = e.touches[0];
    tracking = true; dragging = false; dy = 0; velocity = 0;
    startY = lastY = t.clientY; lastT = e.timeStamp;
    // Starting on the handle / top strip always drags; elsewhere only when the menu is scrolled to the top.
    fromTop = t.clientY - sheet.getBoundingClientRect().top < 44;
  }, { passive: true });

  sheet.addEventListener("touchmove", (e) => {
    if (!tracking) return;
    const y = e.touches[0].clientY, d = y - startY;
    if (!dragging) {
      if (d > 6 && (fromTop || sheet.scrollTop <= 0)) {
        dragging = true; startY = y; sheet.style.transition = "none"; scrim.style.transition = "none";
      } else { if (d < -6) tracking = false; return; }
    }
    e.preventDefault(); // stop the menu from scrolling while it's being pulled
    dy = Math.max(0, y - startY);
    const dt = e.timeStamp - lastT;
    if (dt > 0) velocity = (y - lastY) / dt;
    lastY = y; lastT = e.timeStamp;
    sheet.style.transform = `translateY(${dy}px)`;
    scrim.style.opacity = String(Math.max(0, 1 - dy / (sheet.offsetHeight || 400)));
  }, { passive: false });

  function release() {
    if (!tracking) return;
    tracking = false;
    if (!dragging) return;
    dragging = false;
    sheet.style.transition = ""; scrim.style.transition = "";
    const far = dy > Math.min(140, sheet.offsetHeight * 0.3), fast = velocity > 0.5 && dy > 30;
    sheet.style.transform = ""; scrim.style.opacity = "";
    if (far || fast) close();
  }
  sheet.addEventListener("touchend", release);
  sheet.addEventListener("touchcancel", release);
})();
