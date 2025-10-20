(() => {
  const MARK = "__text_inspector";
  const STORE_KEY = "__TEXT_INSPECTOR"; // refs globales para cleanup
  const DATA_ATTR = `data-${MARK}`;
  const HOVER_ATTR = `data-${MARK}-hover`;
  const TT_ID = "__text_tt";

  // ---------- Helpers básicos ----------
  const pxNum = (v) => Number.parseFloat(v || "0") || 0;

  const hasDirectText = (el) =>
    Array.from(el.childNodes).some(
      (n) => n.nodeType === Node.TEXT_NODE && n.nodeValue.trim().length > 0
    );

  const isVisible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
    if (!el.getClientRects().length) return false;
    return true;
  };

  const toHex = (rgbStr) => {
    const m = rgbStr?.match?.(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/i);
    if (!m) return null;
    const [_, r, g, b, a] = m;
    const h = (n) => Number(n).toString(16).padStart(2, "0");
    const hex = `#${h(r)}${h(g)}${h(b)}`;
    if (a !== undefined && Number(a) < 1) {
      return `${hex}${h(Math.round(Number(a) * 255))}`;
    }
    return hex;
  };

  // Fuente realmente renderizada
  const resolveUsedFont = (el) => {
    const cs = getComputedStyle(el);
    const size = cs.fontSize || "16px";
    const families = (cs.fontFamily || "")
      .split(",")
      .map((s) => s.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean);

    if (document.fonts?.check) {
      for (const name of families) {
        if (document.fonts.check(`${size} "${name}"`) || document.fonts.check(`${size} ${name}`)) {
          return name;
        }
      }
    }
    return families[0] || "sans-serif";
  };

  // Tooltip
  const getTooltip = () => {
    let el = document.getElementById(TT_ID);
    if (!el) {
      el = document.createElement("div");
      el.id = TT_ID;
      Object.assign(el.style, {
        position: "fixed",
        zIndex: "2147483647",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        fontSize: "11px",
        padding: "6px 8px",
        background: "rgba(0,0,0,0.9)",
        color: "#fff",
        borderRadius: "6px",
        pointerEvents: "none",
        display: "none",
        boxShadow: "0 4px 12px rgba(0,0,0,.4)",
        whiteSpace: "pre",
        lineHeight: "1.35",
        maxWidth: "48vw",
        border: "1px solid rgba(255,255,255,.15)"
      });
      document.body.appendChild(el);
    }
    return el;
  };

  const positionTooltip = (e) => {
    const tt = getTooltip();
    const pad = 12;
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    const { innerWidth: w, innerHeight: h } = window;
    const rect = tt.getBoundingClientRect();
    if (x + rect.width + 8 > w) x = w - rect.width - 8;
    if (y + rect.height + 8 > h) y = h - rect.height - 8;
    tt.style.left = `${x}px`;
    tt.style.top = `${y}px`;
  };

  const showTooltip = (text, e) => {
    const tt = getTooltip();
    tt.textContent = text;
    tt.style.display = "block";
    positionTooltip(e);
  };

  const hideTooltip = () => {
    const tt = document.getElementById(TT_ID);
    if (tt) tt.style.display = "none";
  };

  const findTextEl = (start) => {
    let el = start;
    while (el && el !== document.documentElement) {
      if (el.nodeType === 1 && hasDirectText(el) && isVisible(el)) return el;
      el = el.parentElement;
    }
    return null;
  };

  // ---------- Color & contraste (WCAG) ----------
  const parseRGBA = (rgbStr) => {
    const m = rgbStr?.match?.(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/i);
    if (!m) return null;
    const [_, r, g, b, a] = m;
    return { r:+r, g:+g, b:+b, a: a===undefined ? 1 : +a };
  };
  const srgbToLin = (c) => {
    const cs = c/255;
    return cs <= 0.03928 ? cs/12.92 : Math.pow((cs+0.055)/1.055, 2.4);
  };
  const relLuminance = ({r,g,b}) =>
    0.2126*srgbToLin(r) + 0.7152*srgbToLin(g) + 0.0722*srgbToLin(b);

  const contrastRatio = (fg, bg) => {
    const L1 = relLuminance(fg);
    const L2 = relLuminance(bg);
    const light = Math.max(L1, L2), dark = Math.min(L1, L2);
    return (light + 0.05) / (dark + 0.05);
  };

  const isLargeText = (sizePx, weight) => {
    const sz = Number.parseFloat(sizePx) || 0;
    const bold = (Number(weight) || 400) >= 700;
    return sz >= 24 || (sz >= 18.66 && bold);
  };

  const passLevels = (ratio, large) => {
    const AA = large ? ratio >= 3.0 : ratio >= 4.5;
    const AAA = large ? ratio >= 4.5 : ratio >= 7.0;
    return { AA, AAA };
  };

  // Bloque CSS listo para copiar
  const cssBlockFor = (el) => {
    const cs = getComputedStyle(el);
    const fam = resolveUsedFont(el);
    const size = cs.fontSize;
    const weight = cs.fontWeight;
    const style = cs.fontStyle;
    const lineH = cs.lineHeight;
    const letter = cs.letterSpacing;
    const color = cs.color;
    const bg = cs.backgroundColor;
    return [
      `/* Tipografía efectiva del elemento */`,
      `font-family: "${fam}";`,
      `font-size: ${size};`,
      `font-weight: ${weight};`,
      `font-style: ${style};`,
      `line-height: ${lineH};`,
      `letter-spacing: ${letter};`,
      `color: ${color};`,
      `background-color: ${bg};`,
    ].join('\n');
  };

  const formatInfo = (el) => {
    const cs = getComputedStyle(el);
    const fam = resolveUsedFont(el);
    const size = cs.fontSize;
    const weight = cs.fontWeight;
    const style = cs.fontStyle;
    const lineH = cs.lineHeight;
    const letter = cs.letterSpacing;
    const color = cs.color;
    const colorHex = toHex(color);
    const bg = cs.backgroundColor;
    const bgHex = toHex(bg);
    const transform = cs.textTransform;
    const decoration = cs.textDecorationLine;
    const shadow = cs.textShadow;
    const whiteSpace = cs.whiteSpace;
    const align = cs.textAlign;
    const variant = cs.fontVariantCaps;

    const lhPx = lineH === "normal" ? "normal" : `${pxNum(lineH)}px`;
    const szPx = `${pxNum(size)}px`;
    const lhRatio = lineH === "normal" ? "normal" : (pxNum(lineH) / pxNum(size)).toFixed(2);

    const fg = parseRGBA(color);
    const bgc = parseRGBA(bg);
    let contrastTxt = "contrast: n/a";
    if (fg && bgc) {
      const ratio = contrastRatio(fg, bgc);
      const large = isLargeText(size, weight);
      const { AA, AAA } = passLevels(ratio, large);
      const badge = AAA ? "AAA" : (AA ? "AA" : "fail");
      contrastTxt = `contrast: ${ratio.toFixed(2)} • ${badge}${large ? " (large)" : ""}`;
    }

    return [
      `font-family: ${fam}`,
      `font-size: ${size} (${szPx})`,
      `font-weight: ${weight}`,
      `font-style: ${style}`,
      `line-height: ${lineH} (${lhPx}${lhRatio !== "normal" ? ` • ${lhRatio}×` : ""})`,
      `letter-spacing: ${letter}`,
      `color: ${color}${colorHex ? ` (${colorHex})` : ""}`,
      `background: ${bg}${bgHex ? ` (${bgHex})` : ""}`,
      contrastTxt,
      `text-transform: ${transform}`,
      `text-decoration: ${decoration}`,
      `text-shadow: ${shadow || "none"}`,
      `text-align: ${align}`,
      `white-space: ${whiteSpace}`,
      `font-variant-caps: ${variant || "normal"}`,
      `— Alt+Click para copiar bloque CSS —`
    ].join("\n");
  };

  // ---------- Toggle OFF: desactivar completamente ----------
  if (document.documentElement.hasAttribute(MARK)) {
    try {
      // Restaurar outlines y atributos
      document.querySelectorAll(`[${DATA_ATTR}]`).forEach((el) => {
        const prevOutline = el.getAttribute(DATA_ATTR);
        el.style.outline = prevOutline || "";
        el.style.outlineOffset = "";
        el.removeAttribute(DATA_ATTR);
        el.removeAttribute(HOVER_ATTR);
      });

      // Remover listeners con refs reales
      const store = window[STORE_KEY];
      if (store?.onMove) window.removeEventListener("mousemove", store.onMove, true);
      if (store?.onLeaveWindow) window.removeEventListener("mouseleave", store.onLeaveWindow, true);
      if (store?.onAltClick) window.removeEventListener("click", store.onAltClick, true);

      delete window[STORE_KEY];
      document.getElementById(TT_ID)?.remove();
      document.documentElement.removeAttribute(MARK);
      console.log("🧹 Text Inspector desactivado completamente");
    } catch (e) {
      console.warn("Cleanup error:", e);
    }
    return;
  }

  // ---------- Activar ----------
  const candidates = [...document.querySelectorAll("*")].filter(
    (el) => hasDirectText(el) && isVisible(el)
  );

  candidates.forEach((el) => {
    if (!el.hasAttribute(DATA_ATTR)) {
      el.setAttribute(DATA_ATTR, el.style.outline || "");
    }
    el.style.outline = "1px dashed rgba(255, 0, 0, 0.4)";
    el.style.outlineOffset = "2px";
  });

  let currentHover = null;

  const onMove = (e) => {
    const el = findTextEl(e.target);
    if (el !== currentHover) {
      if (currentHover && currentHover.hasAttribute(HOVER_ATTR)) {
        currentHover.style.outline =
          currentHover.getAttribute(DATA_ATTR) || "1px dashed rgba(255,0,0,0.4)";
        currentHover.removeAttribute(HOVER_ATTR);
      }
      currentHover = el;
      if (el) {
        el.setAttribute(HOVER_ATTR, "1");
        el.style.outline = "2px solid rgba(255, 0, 0, 0.9)";
      }
    }
    if (el) {
      showTooltip(formatInfo(el), e);
    } else {
      hideTooltip();
    }
  };

  const onLeaveWindow = () => {
    if (currentHover && currentHover.hasAttribute(HOVER_ATTR)) {
      currentHover.style.outline =
        currentHover.getAttribute(DATA_ATTR) || "1px dashed rgba(255,0,0,0.4)";
      currentHover.removeAttribute(HOVER_ATTR);
    }
    currentHover = null;
    hideTooltip();
  };

  const onAltClick = (e) => {
    if (!e.altKey) return;
    const el = findTextEl(e.target);
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const block = cssBlockFor(el);
    if (typeof copy === 'function') {
      copy(block);
    } else if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(block).catch(()=>{});
    }
    console.log("📋 CSS copiado al portapapeles");
  };

  window[STORE_KEY] = { onMove, onLeaveWindow, onAltClick };
  window.addEventListener("mousemove", onMove, true);
  window.addEventListener("mouseleave", onLeaveWindow, true);
  window.addEventListener("click", onAltClick, true);

  document.documentElement.setAttribute(MARK, "1");
  console.log("🔎 Text Inspector activado. Hover para ver tipografía y contraste. Alt+Click copia el bloque CSS. Volvé a correr para desactivar.");
})();
