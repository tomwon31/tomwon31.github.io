export function createLibrary({ onClose } = {}) {
  let current = null;
  let zoom = 1;

  const root = document.createElement('div');
  root.className = 'library';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '书架');

  const backdrop = document.createElement('div');
  backdrop.className = 'library-backdrop';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'library-close';
  closeBtn.innerHTML = '返回书桌 <kbd>Esc</kbd>';

  const source = document.createElement('p');
  source.className = 'library-source';
  const title = document.createElement('h2');
  title.className = 'library-title';
  const zh = document.createElement('p');
  zh.className = 'library-zh';
  const author = document.createElement('p');
  author.className = 'library-author';
  const rule = document.createElement('hr');
  rule.className = 'library-rule';
  const blurb = document.createElement('p');
  blurb.className = 'library-blurb';
  const readBtn = document.createElement('button');
  readBtn.type = 'button';
  readBtn.className = 'library-read';
  readBtn.textContent = '开始阅读';
  const note = document.createElement('p');
  note.className = 'library-note';

  const cover = document.createElement('article');
  cover.className = 'library-cover';
  cover.append(source, title, zh, author, rule, blurb, readBtn, note);

  const stage = document.createElement('div');
  stage.className = 'library-stage';
  stage.append(closeBtn, cover);

  const reader = document.createElement('section');
  reader.className = 'library-reader';
  reader.hidden = true;
  reader.setAttribute('role', 'document');

  const toolbar = document.createElement('div');
  toolbar.className = 'library-toolbar';
  const readerTitle = document.createElement('h2');
  const spacer = document.createElement('span');
  spacer.className = 'spacer';
  const zoomOut = tool('缩小', '−');
  const zoomLabel = document.createElement('span');
  zoomLabel.className = 'library-zoom';
  const zoomIn = tool('放大', '+');
  const fullBtn = tool('全屏', '全屏');
  const tabBtn = tool('在新标签页打开', '新标签');
  const readerClose = tool('返回书桌', '返回');
  toolbar.append(readerTitle, spacer, zoomOut, zoomLabel, zoomIn, fullBtn, tabBtn, readerClose);

  const frame = document.createElement('iframe');
  frame.title = '阅读';
  frame.setAttribute('referrerpolicy', 'no-referrer');
  reader.append(toolbar, frame);

  root.append(backdrop, stage);
  document.body.append(root, reader);

  function tool(label, text) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'library-tool';
    btn.textContent = text;
    btn.setAttribute('aria-label', label);
    return btn;
  }

  function setZoom(next) {
    zoom = Math.min(1.8, Math.max(0.85, next));
    frame.style.zoom = String(zoom);
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  }

  function showCover(book) {
    current = book;
    source.textContent = book.source;
    title.textContent = book.title;
    zh.textContent = book.titleZh && book.titleZh !== book.title ? book.titleZh : '';
    zh.hidden = !zh.textContent;
    author.textContent = book.author;
    blurb.textContent = book.blurb;
    note.textContent = book.embed ? '' : '原文不支持嵌在页面里，将在新标签页打开。';
    readBtn.dataset.book = book.id;
    root.hidden = false;
    root.setAttribute('aria-label', book.titleZh || book.title);
    reader.hidden = true;
    frame.src = 'about:blank';
  }

  function showReader(book) {
    readerTitle.textContent = book.titleZh || book.title;
    frame.title = book.title;
    setZoom(1);
    frame.src = book.url;
    reader.hidden = false;
    root.hidden = true;
  }

  function hide() {
    root.hidden = true;
    reader.hidden = true;
    if (document.fullscreenElement === reader) document.exitFullscreen?.();
    frame.src = 'about:blank';
    current = null;
  }

  function close() {
    hide();
    onClose?.();
  }

  closeBtn.addEventListener('click', close);
  readerClose.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  readBtn.addEventListener('click', () => {
    if (!current) return;
    if (current.embed) showReader(current);
    else window.open(current.url, '_blank', 'noopener,noreferrer');
  });
  tabBtn.addEventListener('click', () => {
    if (current) window.open(current.url, '_blank', 'noopener,noreferrer');
  });
  zoomOut.addEventListener('click', () => setZoom(zoom - 0.1));
  zoomIn.addEventListener('click', () => setZoom(zoom + 0.1));
  fullBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else reader.requestFullscreen?.();
  });
  setZoom(1);

  return {
    open(book) { showCover(book); },
    hide,
    close,
    isOpen() { return !root.hidden || !reader.hidden; },
    isReading() { return !reader.hidden; },
  };
}
