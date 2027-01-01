/* media.js — AR. PPM media library and image picker. */
(function () {
  'use strict';

  var M = { loaded: false, loading: false, images: [], picker: null, onPick: null, returnFocus: null };
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, props, children) {
    var node = document.createElement(tag);
    props = props || {};
    if (props.className) node.className = props.className;
    if (props.text != null) node.textContent = props.text;
    if (props.attrs) Object.keys(props.attrs).forEach(function (key) { node.setAttribute(key, props.attrs[key]); });
    if (props.on) Object.keys(props.on).forEach(function (key) { node.addEventListener(key, props.on[key]); });
    (children || []).forEach(function (child) { if (child) node.appendChild(child); });
    return node;
  }

  function api(path, method, body) {
    var options = {
      method: method || 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Request': '1' }
    };
    if (body) options.body = JSON.stringify(body);
    return fetch(path, options).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (response.status === 401 && window.ARSessionExpired) window.ARSessionExpired();
        return { status: response.status, body: data };
      });
    });
  }

  function notify(message, bad) {
    if (window.ARToast) window.ARToast(message, !!bad);
    else if ($('mediaStatus')) $('mediaStatus').textContent = message;
  }

  function formatSize(size) {
    if (!size) return '—';
    return size < 1024 * 1024 ? Math.max(1, Math.round(size / 1024)) + ' KB' : (size / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function load(force) {
    if (M.loading) return Promise.resolve(M.images);
    if (M.loaded && !force) return Promise.resolve(M.images);
    M.loading = true;
    if ($('mediaStatus')) $('mediaStatus').textContent = 'Loading media from GitHub…';
    return api('/api/admin-media?action=list').then(function (result) {
      M.loading = false;
      if (!result.body.ok) throw new Error(result.body.error || 'Could not load the media library');
      M.images = Array.isArray(result.body.images) ? result.body.images : [];
      M.loaded = true;
      renderGallery();
      if ($('mediaStatus')) $('mediaStatus').textContent = M.images.length + ' image' + (M.images.length === 1 ? '' : 's') + ' available from the website repository.';
      return M.images;
    }).catch(function (error) {
      M.loading = false;
      if ($('mediaStatus')) $('mediaStatus').textContent = error.message || 'Could not load media.';
      throw error;
    });
  }

  function copyPath(path) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(path).then(function () { notify('Image path copied'); }).catch(function () { fallbackCopy(path); });
    } else fallbackCopy(path);
  }
  function fallbackCopy(path) {
    var input = el('textarea', { attrs: { readonly: 'readonly', 'aria-label': 'Image path' } });
    input.value = path;
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    input.remove();
    notify(ok ? 'Image path copied' : 'Select the image path in its card to copy it', !ok);
  }

  function imageCard(image, choose) {
    var card = el('article', { className: 'media-card' });
    var img = el('img', {
      className: 'media-thumb',
      attrs: { src: image.publicPath, alt: image.name, loading: 'lazy' },
      on: { error: function () { this.hidden = true; } }
    });
    card.appendChild(img);
    var meta = el('div', { className: 'media-card-meta' }, [
      el('strong', { text: image.name }),
      el('span', { className: 'muted small-note', text: (image.category || 'Portfolio image') + ' · ' + formatSize(image.size) })
    ]);
    card.appendChild(meta);
    var path = el('input', {
      className: 'media-path',
      attrs: { type: 'text', readonly: 'readonly', value: image.publicPath, 'aria-label': 'Public image path' }
    });
    path.value = image.publicPath;
    path.addEventListener('focus', function () { this.select(); });
    card.appendChild(path);
    var actions = el('div', { className: 'btn-row media-card-actions' });
    actions.appendChild(el('button', {
      className: 'btn small',
      text: 'Copy path',
      attrs: { type: 'button' },
      on: { click: function () { copyPath(image.publicPath); } }
    }));
    if (choose) {
      actions.appendChild(el('button', {
        className: 'btn small primary',
        text: 'Use image',
        attrs: { type: 'button' },
        on: { click: function () { choose(image); } }
      }));
    } else {
      actions.appendChild(el('a', {
        className: 'btn small ghost',
        text: 'Preview',
        attrs: { href: image.publicPath, target: '_blank', rel: 'noopener noreferrer' }
      }));
    }
    card.appendChild(actions);
    return card;
  }

  function renderGallery() {
    var grid = $('mediaGrid');
    if (!grid) return;
    grid.textContent = '';
    if (!M.images.length) {
      grid.appendChild(el('div', { className: 'media-empty', text: 'No images found yet. Upload an image to start your media library.' }));
      return;
    }
    M.images.forEach(function (image) { grid.appendChild(imageCard(image, null)); });
  }

  function base64FromFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        var comma = dataUrl.indexOf(',');
        if (comma < 0) reject(new Error('Could not read this image'));
        else resolve(dataUrl.slice(comma + 1));
      };
      reader.onerror = function () { reject(new Error('Could not read this image')); };
      reader.readAsDataURL(file);
    });
  }

  function uploadFile(file, afterUpload) {
    if (!file) return;
    var types = ['image/png', 'image/jpeg', 'image/webp'];
    if (types.indexOf(file.type) < 0) { notify('Choose a PNG, JPEG or WebP image.', true); return; }
    if (file.size > 4 * 1024 * 1024) { notify('Image exceeds the 4 MB upload limit.', true); return; }
    if (!file.size) { notify('This image file is empty.', true); return; }
    if ($('mediaStatus')) $('mediaStatus').textContent = 'Preparing ' + file.name + '…';
    base64FromFile(file).then(function (base64) {
      if ($('mediaStatus')) $('mediaStatus').textContent = 'Uploading image to GitHub…';
      return api('/api/admin-media', 'POST', {
        action: 'upload',
        filename: file.name,
        mimeType: file.type,
        base64: base64
      });
    }).then(function (result) {
      if (result.status !== 201 || !result.body.ok || !result.body.image) {
        throw new Error(result.body.error || 'Upload failed');
      }
      var image = result.body.image;
      M.images = M.images.filter(function (item) { return item.path !== image.path; });
      M.images.unshift(image);
      M.loaded = true;
      renderGallery();
      if ($('mediaStatus')) $('mediaStatus').textContent = 'Uploaded ' + image.name + '. Its file is committed to the website repository.';
      notify('Image uploaded to GitHub');
      if (typeof afterUpload === 'function') afterUpload(image);
    }).catch(function (error) {
      if ($('mediaStatus')) $('mediaStatus').textContent = error.message || 'Upload failed.';
      notify(error.message || 'Image upload failed', true);
    });
  }

  function ensurePicker() {
    if (M.picker) return M.picker;
    var overlay = el('div', {
      className: 'media-picker-backdrop',
      attrs: { id: 'mediaPicker', role: 'presentation' },
      on: { click: function (event) { if (event.target === overlay) closePicker(); } }
    });
    var dialog = el('section', {
      className: 'media-picker-dialog',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'mediaPickerTitle' }
    });
    var head = el('div', { className: 'media-picker-head' }, [
      el('div', {}, [
        el('p', { className: 'eyebrow', text: 'ASSET SELECTOR' }),
        el('h2', { text: 'Choose an image', attrs: { id: 'mediaPickerTitle' } }),
        el('p', { className: 'muted small-note', text: 'Select an existing image or upload a new one.' })
      ]),
      el('button', { className: 'btn ghost', text: 'Close', attrs: { type: 'button', 'aria-label': 'Close image picker' }, on: { click: closePicker } })
    ]);
    var upload = el('button', {
      className: 'btn primary',
      text: 'Upload new image',
      attrs: { type: 'button' },
      on: { click: function () {
        var input = el('input', { attrs: { type: 'file', accept: 'image/png,image/jpeg,image/webp' } });
        input.addEventListener('change', function () {
          if (input.files && input.files[0]) uploadFile(input.files[0], function (image) {
            if (M.onPick) M.onPick(image.publicPath);
            closePicker();
          });
        });
        input.click();
      } }
    });
    var grid = el('div', { className: 'media-grid picker-grid', attrs: { id: 'mediaPickerGrid' } });
    dialog.appendChild(head);
    dialog.appendChild(upload);
    dialog.appendChild(grid);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', pickerKeydown);
    M.picker = overlay;
    return overlay;
  }

  function pickerKeydown(event) {
    if (event.key === 'Escape' && M.picker && document.body.contains(M.picker)) closePicker();
    if (event.key === 'Tab' && M.picker && !M.picker.hidden) {
      var focusable = M.picker.querySelectorAll('button:not([disabled]), a[href], input:not([disabled])');
      if (!focusable.length) return;
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }

  function closePicker() {
    if (!M.picker) return;
    M.picker.remove();
    M.picker = null;
    document.removeEventListener('keydown', pickerKeydown);
    if (M.returnFocus && M.returnFocus.focus) M.returnFocus.focus();
    M.returnFocus = null;
    M.onPick = null;
  }

  function renderPicker() {
    var grid = $('mediaPickerGrid');
    if (!grid) return;
    grid.textContent = '';
    if (!M.images.length) {
      grid.appendChild(el('div', { className: 'media-empty', text: 'No existing images. Upload one to use it here.' }));
      return;
    }
    M.images.forEach(function (image) {
      grid.appendChild(imageCard(image, function (selected) {
        if (M.onPick) M.onPick(selected.publicPath);
        closePicker();
      }));
    });
  }

  function pick(currentPath, callback) {
    M.onPick = callback;
    M.returnFocus = document.activeElement;
    Promise.resolve(load(false)).then(function () {
      ensurePicker();
      renderPicker();
      var focus = M.picker.querySelector('button');
      if (focus) focus.focus();
    }).catch(function (error) {
      notify(error.message || 'Could not open image picker', true);
      M.onPick = null;
    });
  }

  function init() {
    if (M.initialized) return;
    M.initialized = true;
    $('mediaUploadTrigger').addEventListener('click', function () { $('mediaFileInput').click(); });
    $('mediaFileInput').addEventListener('change', function () {
      if (this.files && this.files[0]) uploadFile(this.files[0]);
      this.value = '';
    });
    $('mediaRefresh').addEventListener('click', function () { load(true).catch(function () {}); });
  }

  window.ARMedia = {
    show: function () { init(); load(false).catch(function () {}); },
    refresh: function () { return load(true); },
    pick: pick
  };
})();
