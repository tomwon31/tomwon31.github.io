const STORAGE_KEY = 'tomwon31.notebook';
const MAX_CHARS = 8000;
const MAX_PAGES = 200;
const BEND = 38;

function ease(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

function freshState() {
  return { index: 0, pages: ['', ''] };
}

export function createNotebook() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrowQuery = window.matchMedia('(max-width: 700px)');
  let narrow = narrowQuery.matches;
  let { index, pages } = loadState();
  let turning = false;
  let turnGen = 0;
  let turnRaf = 0;
  let saveTimer = 0;
  let backdropArmed = false;

  const root = document.createElement('div');
  root.className = 'notebook';
  root.hidden = true;
  root.dataset.turning = '0';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '笔记本');

  const backdrop = document.createElement('div');
  backdrop.className = 'notebook-backdrop';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'notebook-close';
  closeBtn.innerHTML = '合上 <kbd>Esc</kbd>';

  const book = document.createElement('div');
  book.className = 'book';

  const prevBtn = navButton('prev', '上一页', 'M14.5 5.5 L8 12 L14.5 18.5');
  const nextBtn = navButton('next', '下一页', 'M9.5 5.5 L16 12 L9.5 18.5');
  const spread = document.createElement('div');
  spread.className = 'spread';
  book.append(prevBtn, nextBtn, spread);

  const stage = document.createElement('div');
  stage.className = 'notebook-stage';
  stage.append(closeBtn, book);
  root.append(backdrop, stage);
  document.body.append(root);

  prevBtn.addEventListener('click', () => { if (index > 0) turn(-1); });
  nextBtn.addEventListener('click', () => turn(1));
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('pointerdown', (event) => {
    backdropArmed = event.target === backdrop;
  });
  backdrop.addEventListener('click', (event) => {
    if (backdropArmed && event.target === backdrop) close();
    backdropArmed = false;
  });
  narrowQuery.addEventListener('change', () => {
    narrow = narrowQuery.matches;
    if (!narrow && index % 2 === 1) index -= 1;
    cancelTurn();
    if (!root.hidden) render();
  });
  window.addEventListener('resize', () => {
    if (root.hidden || !turning) return;
    cancelTurn();
    render();
  });
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow();
  });

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return freshState();
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.pages)) return freshState();
      const nextPages = data.pages.slice(0, MAX_PAGES).map((page) => String(page ?? '').slice(0, MAX_CHARS));
      if (nextPages.length === 0) return freshState();
      if (nextPages.length % 2 === 1) nextPages.push('');
      let nextIndex = Number(data.index);
      if (!Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex >= nextPages.length) nextIndex = 0;
      if (!narrow && nextIndex % 2 === 1) nextIndex -= 1;
      return { index: nextIndex, pages: nextPages };
    } catch {
      return freshState();
    }
  }

  function ensure(last) {
    while (pages.length <= last && pages.length < MAX_PAGES) pages.push('');
    if (pages.length % 2 === 1 && pages.length < MAX_PAGES) pages.push('');
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    try {
      let end = Math.max(narrow ? index + 1 : index + 2, 2);
      for (let i = pages.length - 1; i >= end; i -= 1) {
        if (pages[i]) {
          end = i + 1;
          break;
        }
      }
      if (end % 2 === 1) end += 1;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: 1,
        index,
        pages: pages.slice(0, end).map((page) => page.slice(0, MAX_CHARS)),
      }));
    } catch {
      // Private mode or a full quota: the notes still live for this visit.
    }
  }

  function commit() {
    spread.querySelectorAll('textarea.write').forEach((area) => {
      const i = Number(area.dataset.i);
      if (!Number.isNaN(i) && i >= 0 && i < pages.length) pages[i] = area.value.slice(0, MAX_CHARS);
    });
  }

  function readScrolls() {
    const map = {};
    spread.querySelectorAll('textarea.write').forEach((area) => {
      map[area.dataset.i] = area.scrollTop;
    });
    return map;
  }

  function paintNav() {
    const step = narrow ? 1 : 2;
    prevBtn.classList.toggle('is-off', index === 0);
    prevBtn.setAttribute('aria-disabled', index === 0 ? 'true' : 'false');
    const capped = index + step >= MAX_PAGES;
    nextBtn.classList.toggle('is-off', capped);
    nextBtn.setAttribute('aria-disabled', capped ? 'true' : 'false');
    book.dataset.page = String(index);
    book.dataset.spread = String(Math.floor(index / (narrow ? 1 : 2)));
  }

  function makeSheet(i, side, { editable = true, scrollTop = 0 } = {}) {
    const sheet = document.createElement('div');
    sheet.className = `sheet ${side}`;
    const inkSide = side === 'right' ? 'right' : 'left';
    let ink;
    if (editable) {
      ink = document.createElement('textarea');
      ink.className = `write ${inkSide}`;
      ink.value = pages[i] || '';
      ink.dataset.i = String(i);
      ink.maxLength = MAX_CHARS;
      ink.spellcheck = false;
      ink.placeholder = '在此书写';
      ink.setAttribute('aria-label', `第${i + 1}页`);
      ink.addEventListener('input', () => {
        pages[i] = ink.value;
        scheduleSave();
      });
    } else {
      ink = document.createElement('div');
      ink.className = `write static ${inkSide}`;
      ink.textContent = pages[i] || '';
      if (scrollTop) ink.style.transform = `translateY(${-scrollTop}px)`;
    }
    const folio = document.createElement('span');
    folio.className = 'folio';
    folio.textContent = String(i + 1);
    sheet.append(ink, folio);
    return sheet;
  }

  function makeGutter() {
    const gutter = document.createElement('div');
    gutter.className = 'gutter';
    return gutter;
  }

  function render() {
    if (!narrow && index % 2 === 1) index -= 1;
    ensure(narrow ? index : index + 1);
    spread.classList.toggle('single', narrow);
    if (narrow) {
      spread.replaceChildren(makeSheet(index, 'single'));
    } else {
      spread.replaceChildren(
        makeSheet(index, 'left'),
        makeGutter(),
        makeSheet(index + 1, 'right'),
      );
    }
    paintNav();
  }

  function halfFace(kind, spec, portion) {
    const face = document.createElement('div');
    face.className = `face ${kind}`;
    const slice = document.createElement('div');
    slice.className = `slice ${spec.side}`;
    slice.style.width = `${spec.pageW}px`;
    slice.style.left = portion === 'right' ? `${-spec.pageW / 2}px` : '0px';
    slice.style.top = `${-(spec.scrollTop || 0)}px`;
    slice.textContent = spec.text;
    const shade = document.createElement('div');
    shade.className = 'shade';
    const crest = document.createElement('div');
    crest.className = 'crest';
    const clip = document.createElement('div');
    clip.className = 'clip';
    clip.append(slice, shade, crest);
    face.append(clip);
    return face;
  }

  function makeHalf(name, width, spine) {
    const node = document.createElement('div');
    node.className = `half ${name}`;
    node.style.width = `${width}px`;
    node.style.height = '100%';
    if (spine === 'left') {
      node.style.left = name === 'near' ? '0px' : '100%';
      node.style.transformOrigin = '0% 50%';
    } else {
      node.style.left = 'auto';
      node.style.right = name === 'near' ? '0px' : '100%';
      node.style.transformOrigin = '100% 50%';
    }
    return node;
  }

  function makeLeaf(box, spec) {
    const leaf = document.createElement('div');
    leaf.className = 'leaf';
    leaf.dataset.spine = spec.spine;
    leaf.style.left = `${box.left}px`;
    leaf.style.top = `${box.top}px`;
    leaf.style.width = `${box.width}px`;
    leaf.style.height = `${box.height}px`;
    const halfW = box.width / 2;
    const inner = makeHalf('near', halfW, spec.spine);
    const outer = makeHalf('far', halfW, spec.spine);
    const spineLeft = spec.spine === 'left';
    const innerFront = halfFace('front', spec.front, spineLeft ? 'left' : 'right');
    const outerFront = halfFace('front', spec.front, spineLeft ? 'right' : 'left');
    const innerBack = halfFace('back', spec.back, spineLeft ? 'right' : 'left');
    const outerBack = halfFace('back', spec.back, spineLeft ? 'left' : 'right');
    inner.append(innerFront, innerBack, outer);
    outer.append(outerFront, outerBack);
    leaf.append(inner);
    return {
      leaf,
      inner,
      outer,
      innerFront,
      outerFront,
      innerBack,
      outerBack,
      innerShades: [innerFront, innerBack].map((face) => face.querySelector('.shade')),
      outerShades: [outerFront, outerBack].map((face) => face.querySelector('.shade')),
      crests: [outerFront, outerBack].map((face) => face.querySelector('.crest')),
    };
  }

  function showTurned(front, back, turned) {
    front.style.visibility = turned ? 'hidden' : 'visible';
    back.style.visibility = turned ? 'visible' : 'hidden';
  }

  function pose(parts, t, sign) {
    const flip = sign * 180 * t;
    const bend = sign * BEND * Math.sin(Math.PI * t);
    parts.inner.style.transform = `rotateY(${flip.toFixed(2)}deg)`;
    parts.outer.style.transform = `rotateY(${bend.toFixed(2)}deg)`;
    showTurned(parts.innerFront, parts.innerBack, Math.abs(flip) >= 90);
    showTurned(parts.outerFront, parts.outerBack, Math.abs(flip + bend) >= 90);
    const edge = Math.abs(Math.sin((flip * Math.PI) / 180));
    const innerOpacity = (0.72 * edge).toFixed(3);
    const outerOpacity = Math.min(0.8, 0.55 * edge + (Math.abs(bend) / BEND) * 0.28).toFixed(3);
    const crestOpacity = (0.85 * Math.sin(Math.PI * t)).toFixed(3);
    for (const node of parts.innerShades) node.style.opacity = innerOpacity;
    for (const node of parts.outerShades) node.style.opacity = outerOpacity;
    for (const node of parts.crests) node.style.opacity = crestOpacity;
  }

  function placeShadow(shadow, box, t, spine) {
    const along = 1 - t;
    const x = spine === 'left'
      ? box.left + along * box.width
      : box.left + (1 - along) * box.width;
    shadow.style.left = `${x - box.width * 0.08}px`;
    shadow.style.opacity = String(Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) * 0.55);
    if (spine === 'right') shadow.style.transform = 'scaleX(-1)';
  }

  function sheetBox(sheet) {
    return {
      left: sheet.offsetLeft,
      top: sheet.offsetTop,
      width: sheet.clientWidth,
      height: sheet.clientHeight,
    };
  }

  function blankSpec(side, pageW) {
    return { text: '', side, scrollTop: 0, pageW, folio: '' };
  }

  function textSpec(i, side, pageW, scrollTop) {
    return {
      text: pages[i] || '',
      side,
      scrollTop: scrollTop || 0,
      pageW,
      folio: String(i + 1),
    };
  }

  function cancelTurn() {
    if (!turning) return;
    turnGen += 1;
    turning = false;
    cancelAnimationFrame(turnRaf);
    root.dataset.turning = '0';
  }

  function play(src, dest, dir) {
    const gen = ++turnGen;
    turning = true;
    root.dataset.turning = '1';
    const scrolls = readScrolls();
    const forward = dir > 0;
    spread.replaceChildren();

    let cover;
    if (narrow) {
      cover = makeSheet(dest, 'single', { editable: false, scrollTop: 0 });
      spread.append(cover);
    } else if (forward) {
      const left = makeSheet(src, 'left', { editable: false, scrollTop: scrolls[src] || 0 });
      const right = makeSheet(dest + 1, 'right', { editable: false, scrollTop: 0 });
      spread.append(left, makeGutter(), right);
      cover = right;
    } else {
      const left = makeSheet(dest, 'left', { editable: false, scrollTop: 0 });
      const right = makeSheet(src + 1, 'right', { editable: false, scrollTop: scrolls[src + 1] || 0 });
      spread.append(left, makeGutter(), right);
      cover = left;
    }

    const box = sheetBox(cover);
    const spine = forward ? 'left' : 'right';
    const sign = spine === 'left' ? -1 : 1;
    let front;
    let back;
    if (narrow) {
      front = textSpec(src, 'left', box.width, scrolls[src] || 0);
      back = blankSpec('left', box.width);
    } else if (forward) {
      front = textSpec(src + 1, 'right', box.width, scrolls[src + 1] || 0);
      back = textSpec(dest, 'left', box.width, 0);
    } else {
      front = textSpec(src, 'left', box.width, scrolls[src] || 0);
      back = textSpec(dest + 1, 'right', box.width, 0);
    }

    const parts = makeLeaf(box, { spine, front, back });
    const shadow = document.createElement('div');
    shadow.className = 'turn-shadow';
    const layer = document.createElement('div');
    layer.className = 'turn-layer';
    layer.append(shadow, parts.leaf);
    spread.append(layer);
    pose(parts, 0, sign);

    const dur = reduced ? 280 : 780;
    let lastTick = performance.now();
    let elapsed = 0;
    const step = (now) => {
      if (gen !== turnGen) return;
      const delta = Math.min(34, Math.max(0, now - lastTick));
      lastTick = now;
      elapsed += delta;
      const t = Math.min(1, elapsed / dur);
      const eased = ease(t);
      root.dataset.progress = eased.toFixed(3);
      pose(parts, eased, sign);
      placeShadow(shadow, box, eased, spine);
      if (t < 1) {
        turnRaf = requestAnimationFrame(step);
        return;
      }
      turning = false;
      root.dataset.turning = '0';
      root.dataset.progress = '1';
      render();
    };
    turnRaf = requestAnimationFrame(step);
  }

  function turn(dir) {
    if (turning || root.hidden) return;
    if (dir < 0 && index === 0) return;
    const step = narrow ? 1 : 2;
    if (dir > 0 && index + step >= MAX_PAGES) return;
    commit();
    const src = index;
    const dest = dir < 0 ? Math.max(0, index - step) : index + step;
    ensure(narrow ? dest : dest + 1);
    index = dest;
    saveNow();
    play(src, index, dir);
  }

  function open() {
    if (!root.hidden) return;
    render();
    root.hidden = false;
    document.body.classList.add('notebook-open');
    requestAnimationFrame(() => {
      root.classList.add('is-open');
      const area = root.querySelector('textarea.write');
      area?.focus({ preventScroll: true });
    });
  }

  function close() {
    if (root.hidden) return;
    commit();
    cancelTurn();
    saveNow();
    root.classList.remove('is-open');
    root.hidden = true;
    document.body.classList.remove('notebook-open');
    render();
  }

  return {
    open,
    close,
    isOpen() {
      return !root.hidden;
    },
  };
}

function navButton(dir, label, d) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `book-nav ${dir}`;
  btn.setAttribute('aria-label', label);
  btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return btn;
}
