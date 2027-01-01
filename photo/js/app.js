(() => {
  const parseProjectsXmlString = xmlText => {
    try {
      if (!xmlText || !xmlText.trim()) {
        console.warn('[karachinsky] projects-xml is empty');
        return [];
      }
      const cleaned = xmlText.replace(/^\s*<\?xml[\s\S]*?\?>/i, '').trim();
      const doc = new DOMParser().parseFromString(cleaned, 'application/xml');
      if (doc.querySelector('parsererror')) {
        console.error('[karachinsky] XML parsererror:', doc.querySelector('parsererror').textContent);
        return [];
      }
      const nodes = [...doc.querySelectorAll('projects > project')];
      return nodes.map(node => {
        const photoTags = {};
        node.querySelectorAll('photoTags > photo').forEach(pNode => {
          const id = pNode.getAttribute('id');
          if (!id) return;
          photoTags[id] = [...pNode.querySelectorAll('tag')].map(t => t.textContent.trim()).filter(Boolean);
        });
        const photoCountries = {};
        node.querySelectorAll('photoCountries > photo').forEach(pNode => {
          const id = pNode.getAttribute('id');
          if (!id) return;
          photoCountries[id] = [...pNode.querySelectorAll('country')].map(c => c.textContent.trim()).filter(Boolean);
        });
        const files = {};
        node.querySelectorAll(':scope > files > file').forEach(fNode => {
          const id = (fNode.getAttribute('id') || '').trim();
          const name = (fNode.textContent || '').trim();
          if (id && name) files[id] = name;
        });
        const obj = {
          slug: node.getAttribute('slug') || '',
          title: node.getAttribute('title') || '',
          dir: node.getAttribute('dir') || '',
          count: Number(node.getAttribute('count') || 0),
          tags: [...node.querySelectorAll(':scope > tags > tag')].map(t => t.textContent.trim()).filter(Boolean),
          countries: [...node.querySelectorAll(':scope > countries > country')].map(c => c.textContent.trim()).filter(Boolean),
          displayOnMain: (node.getAttribute('display_on_main') || 'true').trim().toLowerCase() !== 'false',
          manifesto: (node.querySelector(':scope > manifesto')?.textContent || '').trim()
        };
        if (Object.keys(photoTags).length) obj.photoTags = photoTags;
        if (Object.keys(photoCountries).length) obj.photoCountries = photoCountries;
        if (Object.keys(files).length) obj.files = files;
        return obj;
      });
    } catch {
      return [];
    }
  };

  const inlineXmlEl = document.getElementById('projects-xml');
  const projects = parseProjectsXmlString(inlineXmlEl ? inlineXmlEl.textContent : '');
  const params = new URLSearchParams(location.search);
  const page = document.body.dataset.page;
  const EASE_LERP = 0.085;
  const DESKTOP_COLS = [3, 5, 7, 9];
  const MOBILE_QUERY = window.matchMedia('(max-width: 768px)');
  const isMobile = () => MOBILE_QUERY.matches;

  const getPhotoSrc = (p, num) => {
    const fname = p && p.files && p.files[String(num)];
    if (fname) return `${p.dir}/${encodeURIComponent(fname)}`;
    return `${p.dir}/${num}.jpg`;
  };
  const getPhotoFilename = (p, num) => (p && p.files && p.files[String(num)]) || `${num}.jpg`;
  const getProjectHref = p => (p && p.isBook && p.url) ? p.url : `project.html?p=${p.slug}`;

  const shuffle = arr => {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const buildItems = () => {
    const list = [];
    let counter = 0;
    projects.forEach((p, pIdx) => {
      if (p && (p.isBook || p.hidden)) return;
      const itemCount = p.isBook ? 1 : p.count;
      for (let num = 1; num <= itemCount; num += 1) {
        const frameCountries = (p.photoCountries && p.photoCountries[String(num)]) || p.countries || [];
        const src = p.isBook ? (p.previewSrc || 's/book/mockup-pair.jpg') : getPhotoSrc(p, num);
        list.push({
          src,
          project: p,
          pIdx,
          frame: num,
          tags: (p.photoTags && p.photoTags[String(num)]) || p.tags || [],
          countries: frameCountries,
          speed: 0.14 + ((counter % 5) * 0.03)
        });
        counter += 1;
      }
    });
    return shuffle(list);
  };

  // Parallax (kept, scoped to visible tiles via IntersectionObserver)
  const parallaxState = { targets: [], rafId: null };
  const visibleFrames = new WeakSet();

  const visibilityObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) visibleFrames.add(entry.target);
          else visibleFrames.delete(entry.target);
        });
      }, { rootMargin: '220px 0px' })
    : null;

  const registerParallax = galleryEl => {
    if (visibilityObserver) {
      for (const oldItem of parallaxState.targets) {
        if (oldItem.frame) visibilityObserver.unobserve(oldItem.frame);
      }
    }
    if (!galleryEl) {
      parallaxState.targets = [];
      return;
    }
    const frames = [...galleryEl.querySelectorAll('.tile-frame')];
    parallaxState.targets = frames.map(frame => {
      visibilityObserver?.observe(frame);
      const img = frame.querySelector('img');
      const speed = Number(frame.dataset.speed || 0.16);
      return { frame, img, speed, currentY: 0, targetY: 0 };
    });
  };

  const tickParallax = () => {
    const vh = window.innerHeight || 900;
    const reads = [];

    // Phase 1: read layout only
    for (const item of parallaxState.targets) {
      if (!item.img || !item.frame.isConnected) continue;
      if (visibilityObserver && !visibleFrames.has(item.frame)) continue;
      reads.push({ item, rect: item.frame.getBoundingClientRect() });
    }

    // Phase 2: write styles only
    let needsMore = false;
    for (const { item, rect } of reads) {
      const centerOffset = (rect.top + rect.height * 0.5 - vh * 0.5) / vh;
      const maxShift = Math.max(8, rect.height * 0.08);
      item.targetY = Math.max(-maxShift, Math.min(maxShift, -centerOffset * maxShift * 1.6 * (item.speed / 0.16)));

      const delta = item.targetY - item.currentY;
      if (Math.abs(delta) > 0.08) {
        item.currentY += delta * EASE_LERP;
        needsMore = true;
      } else {
        item.currentY = item.targetY;
      }
      item.img.style.setProperty('--parallax-y', `${item.currentY.toFixed(2)}px`);
    }

    parallaxState.rafId = needsMore ? requestAnimationFrame(tickParallax) : null;
  };

  const startParallaxLoop = () => {
    if (!parallaxState.rafId) parallaxState.rafId = requestAnimationFrame(tickParallax);
  };

  const ensureColumns = (galleryEl, count) => {
    let cols = [...galleryEl.querySelectorAll(':scope > .gallery-col')];
    if (cols.length === count) return cols;
    galleryEl.innerHTML = '';
    cols = [];
    for (let i = 0; i < count; i += 1) {
      const col = document.createElement('div');
      col.className = 'gallery-col';
      galleryEl.appendChild(col);
      cols.push(col);
    }
    return cols;
  };

  const appendTiles = (galleryEl, htmlList, colCount) => {
    const cols = ensureColumns(galleryEl, colCount);
    const tpl = document.createElement('template');
    let cursor = 0;
    htmlList.forEach(html => {
      tpl.innerHTML = html.trim();
      const node = tpl.content.firstElementChild;
      if (!node) return;
      if (node.classList.contains('is-book-tile')) {
        cols[0].prepend(node);
      } else {
        cols[cursor % cols.length].appendChild(node);
        cursor += 1;
      }
    });
  };

  const revealImage = img => {
    const frame = img.closest('.tile-frame');
    const finish = () => {
      if (frame && img.naturalWidth && img.naturalHeight && !frame.dataset.ratioLocked) {
        frame.style.setProperty('--ratio', `${img.naturalWidth} / ${img.naturalHeight}`);
        frame.dataset.ratioLocked = '1';
      }
      requestAnimationFrame(() => {
        img.classList.add('is-loaded');
        frame?.classList.add('is-loaded');
      });
    };
    if (typeof img.decode === 'function') img.decode().then(finish).catch(finish);
    else finish();
  };

  const imageObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries, obs) => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          const img = entry.target;
          const src = img.dataset.src;
          if (src) {
            img.addEventListener('load', () => revealImage(img), { once: true });
            img.src = src;
            img.removeAttribute('data-src');
          }
          obs.unobserve(img);
        });
      }, { rootMargin: '900px 0px' })
    : null;

  const loadImgNow = img => {
    const src = img.dataset.src;
    if (!src) return;
    img.addEventListener('load', () => revealImage(img), { once: true });
    img.addEventListener('error', () => {
      img.classList.add('is-loaded');
      img.closest('.tile-frame')?.classList.add('is-loaded');
    }, { once: true });
    img.src = src;
    img.removeAttribute('data-src');
    if (img.complete && img.naturalWidth) revealImage(img);
  };

  const observeImages = container => {
    if (!container) return;
    const imgs = [...container.querySelectorAll('img[data-src]')];
    const vh = window.innerHeight || 900;
    imgs.forEach(img => {
      const rect = img.getBoundingClientRect();
      const nearViewport = rect.top < vh + 1200;
      if (!imageObserver || nearViewport) {
        loadImgNow(img);
      } else {
        imageObserver.observe(img);
      }
    });
    // Fallback for file:// / headless quirks where IO may not fire
    setTimeout(() => {
      container.querySelectorAll('img[data-src]').forEach(img => {
        const r = img.getBoundingClientRect();
        if (r.top < (window.innerHeight || 900) + 1800) loadImgNow(img);
      });
    }, 400);
  };

  let openLightboxDirect = null;

  const initLightbox = () => {
    const lb = document.getElementById('lightbox');
    const lbImg = document.getElementById('lightbox-img');
    const lbProjectLink = document.getElementById('lb-project-link');
    const lbFrame = document.getElementById('lb-frame');
    const lbDetails = document.getElementById('lb-details');
    const prev = document.getElementById('prev');
    const next = document.getElementById('next');
    if (!lb || !lbImg) return;

    let items = [];
    let idx = 0;

    const renderCurrent = () => {
      const current = items[idx];
      if (!current) return;
      lbImg.src = current.src;
      lbImg.alt = current.alt;
      if (lbProjectLink) { lbProjectLink.textContent = current.title; lbProjectLink.href = current.href; }
      if (lbFrame) lbFrame.textContent = current.frame ? `#${current.frame}` : '';
      if (current.frame) {
        const cleanParams = new URLSearchParams(location.search);
        cleanParams.delete('frame');
        const qs = cleanParams.toString();
        history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}#${encodeURIComponent(current.frame)}`);
      }
      if (lbDetails) {
        const tagList = (current.tags || '').split('·').map(s => s.trim()).filter(Boolean);
        const countryList = (current.countries || '').split(',').map(s => s.trim()).filter(Boolean);
        const nodes = [
          ...tagList.map(t => `<a class="lb-meta-link" href="index.html?tag=${encodeURIComponent(t)}" data-lb-tag="${t}">${t}</a>`),
          ...countryList.map(c => `<a class="lb-meta-link" href="index.html?country=${encodeURIComponent(c)}" data-lb-country="${c}">${c}</a>`)
        ];
        lbDetails.innerHTML = nodes.join('<span class="lb-meta-sep" style="text-decoration:none;border-bottom:none;"> / </span>');
      }
    };

    const open = (list, i) => { items = list; idx = i; renderCurrent(); lb.classList.add('active'); };
    openLightboxDirect = open;
    const step = d => { if (items.length) { idx = (idx + d + items.length) % items.length; renderCurrent(); } };

    document.addEventListener('click', e => {
      const frame = e.target.closest('.tile-frame');
      if (!frame || frame.closest('.is-rhythm-void')) return;
      if (frame.dataset.bookUrl) {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          location.href = frame.dataset.bookUrl;
        }
        return;
      }
      const gallery = frame.closest('.gallery');
      if (!gallery) return;
      const frames = [...gallery.querySelectorAll('.tile-frame')];
      if (page === 'project') {
        frames.sort((a, b) => Number(a.dataset.frame || 0) - Number(b.dataset.frame || 0));
      } else {
        const cols = [...gallery.querySelectorAll(':scope > .gallery-col')];
        if (cols.length > 1) {
          const colMeta = new Map();
          cols.forEach((col, colIdx) => {
            const colFrames = [...col.querySelectorAll('.tile-frame')];
            colFrames.forEach((el, rowIdx) => {
              colMeta.set(el, { rowIdx, colIdx });
            });
          });
          frames.sort((a, b) => {
            const ma = colMeta.get(a) || { rowIdx: 0, colIdx: 0 };
            const mb = colMeta.get(b) || { rowIdx: 0, colIdx: 0 };
            if (ma.rowIdx !== mb.rowIdx) return ma.rowIdx - mb.rowIdx;
            return ma.colIdx - mb.colIdx;
          });
        }
      }
      const list = frames.map(el => {
        const img = el.querySelector('img');
        const slug = el.dataset.slug || '';
        const frameNum = el.dataset.frame || '';
        const href = slug ? `project.html?p=${slug}${frameNum ? `#${encodeURIComponent(frameNum)}` : ''}` : '#';
        return {
          src: img?.getAttribute('src') || img?.dataset.src || '',
          alt: img?.getAttribute('alt') || '',
          title: el.dataset.title || '',
          href,
          frame: frameNum,
          filename: el.dataset.filename || '',
          tags: el.dataset.tags || '',
          countries: el.dataset.countries || ''
        };
      });
      open(list, frames.indexOf(frame));
    });

    const closeLightbox = () => {
      lb.classList.remove('active');
      const cleanParams = new URLSearchParams(location.search);
      const hadFrameParam = cleanParams.has('frame');
      if (hadFrameParam) cleanParams.delete('frame');
      if (location.hash || hadFrameParam) {
        const qs = cleanParams.toString();
        history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
      }
    };

    lb.addEventListener('click', e => {
      const metaLink = e.target.closest('.lb-meta-link');
      if (metaLink) {
        if (page === 'home' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          const tag = metaLink.dataset.lbTag;
          const country = metaLink.dataset.lbCountry;
          closeLightbox();
          const url = new URL(location.href);
          if (tag) url.searchParams.set('tag', tag);
          else if (country) url.searchParams.set('country', country);
          location.href = url.toString();
        }
        return;
      }
      if (e.target === lb || e.target === lbImg) closeLightbox();
    });

    prev?.addEventListener('click', e => { e.stopPropagation(); step(-1); });
    next?.addEventListener('click', e => { e.stopPropagation(); step(1); });

    document.addEventListener('keydown', e => {
      if (!lb.classList.contains('active')) return;
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    });

    // Touch swipe navigation in lightbox (mobile & touch screens)
    let touchStartX = 0;
    let touchStartY = 0;
    let touchTracking = false;
    let touchMoved = false;
    const SWIPE_THRESHOLD = 48;

    lb.addEventListener('touchstart', e => {
      if (!lb.classList.contains('active')) return;
      if (!e.touches || e.touches.length !== 1) {
        touchTracking = false;
        return;
      }
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchTracking = true;
      touchMoved = false;
    }, { passive: true });

    lb.addEventListener('touchmove', e => {
      if (!touchTracking || !e.touches || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - touchStartX;
      const dy = e.touches[0].clientY - touchStartY;
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        touchMoved = true;
      }
    }, { passive: true });

    lb.addEventListener('touchend', e => {
      if (!touchTracking) return;
      touchTracking = false;
      const touch = e.changedTouches && e.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - touchStartX;
      const dy = touch.clientY - touchStartY;
      if (Math.abs(dx) >= SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (dx < 0) step(1);
        else step(-1);
        if (touchMoved) {
          const suppressClick = ev => {
            ev.preventDefault();
            ev.stopPropagation();
          };
          lb.addEventListener('click', suppressClick, { capture: true, once: true });
          setTimeout(() => lb.removeEventListener('click', suppressClick, { capture: true }), 250);
        }
      }
    }, { passive: true });
  };

  let getHomeSlideshowItems = null;

  if (page === 'home') {
    const nav = document.getElementById('series-nav');
    const tagList = document.getElementById('tag-list');
    const filterBar = document.querySelector('.filter-bar');
    const manifestoBlock = document.getElementById('manifesto-block');
    const gallery = document.getElementById('home-gallery');
    const clearBtn = document.getElementById('clear-tags');
    const colsRange = document.getElementById('cols-range');
    const burgerBtn = document.getElementById('burger-btn');
    const countryDropdown = document.getElementById('country-dropdown');
    const countryToggle = document.getElementById('country-toggle');
    const countryLabel = document.getElementById('country-label');
    const countryMenu = document.getElementById('country-menu');

    const setMobileMenuOpen = open => {
      filterBar?.classList.toggle('is-menu-open', open);
      burgerBtn?.setAttribute('aria-expanded', String(open));
      if (isMobile()) {
        document.documentElement.style.overflow = open ? 'hidden' : '';
        document.body.style.overflow = open ? 'hidden' : '';
      } else {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
      }
    };

    burgerBtn?.addEventListener('click', () => {
      const nextOpen = !filterBar.classList.contains('is-menu-open');
      setMobileMenuOpen(nextOpen);
    });

    const storageKey = () => (isMobile() ? 'karachinsky_cols_mobile' : 'karachinsky_cols');
    const defaultCols = () => (isMobile() ? 1 : 5);

    const snapDesktopCols = val => {
      const n = Number(val);
      if (!Number.isFinite(n)) return null;
      return DESKTOP_COLS.reduce((best, c) => (Math.abs(n - c) < Math.abs(n - best) ? c : best), DESKTOP_COLS[0]);
    };

    const getEffectiveCols = () => {
      if (isMobile()) return 1;
      const rawColsParam = params.get('cols');
      const fromUrl = rawColsParam !== null ? snapDesktopCols(rawColsParam) : null;
      if (fromUrl) return fromUrl;
      try {
        const v89 = localStorage.getItem('karachinsky_cols_v89');
        if (v89 === '3' || v89 === '5' || v89 === '7' || v89 === '9') return Number(v89);
        localStorage.removeItem('karachinsky_cols');
        localStorage.removeItem('karachinsky_cols_v56');
      } catch {}
      return 5;
    };

    let activeTag = (params.get('tag') || params.get('tags') || '').split(',')[0].trim() || null;
    let activeCountry = (params.get('country') || '').trim().toLowerCase() || null;
    let cols = getEffectiveCols();

    const persistCols = () => {
      if (isMobile()) return;
      try {
        localStorage.setItem(storageKey(), String(cols));
        localStorage.setItem('karachinsky_cols_v89', String(cols));
      } catch {}
    };

    const allItems = buildItems();
    const desiredTagOrder = ['portraits', 'street', 'b&w', 'color'];
    const rawTags = [...new Set(projects.flatMap(p => p.tags || []))].filter(t => t !== 'reflection');
    const allTags = [
      ...desiredTagOrder.filter(t => rawTags.includes(t)),
      ...rawTags.filter(t => !desiredTagOrder.includes(t))
    ];
    if (nav) nav.innerHTML = projects.map(p => `<a href="project.html?p=${p.slug}">${p.title}</a>`).join('');

    const syncUrl = () => {
      const nextParams = new URLSearchParams();
      if (activeTag) nextParams.set('tag', activeTag);
      if (activeCountry) nextParams.set('country', activeCountry);
      if (!isMobile() && cols !== defaultCols()) nextParams.set('cols', String(cols));
      const qs = nextParams.toString();
      history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
    };

    const applyGalleryCols = value => {
      const snapped = isMobile() ? 1 : (snapDesktopCols(value) ?? 5);
      gallery.style.setProperty('--cols', String(snapped));
      gallery.dataset.cols = String(snapped);
      const compact = !isMobile() && snapped >= 9;
      gallery.style.setProperty('--gap', compact ? '6px' : snapped >= 5 ? '10px' : '16px');
      gallery.classList.toggle('is-compact', compact);
    };

    const renderTags = () => {
      tagList.innerHTML = allTags
        .map(t => `<button type="button" class="tag-btn ${activeTag === t ? 'is-active' : ''}" data-tag="${t}">${t}</button>`)
        .join('');
    };

    const getAvailableCountries = () => {
      const pool = activeTag ? allItems.filter(item => item.tags.includes(activeTag)) : allItems;
      const set = new Set();
      pool.forEach(item => (item.countries || []).forEach(c => set.add(c.toLowerCase())));
      return set;
    };

    const renderCountryState = () => {
      const available = getAvailableCountries();
      if (activeCountry && !available.has(activeCountry)) { activeCountry = null; syncUrl(); }
      countryLabel.textContent = activeCountry || 'countries';
      countryToggle.classList.toggle('is-active', Boolean(activeCountry));
      countryMenu?.querySelectorAll('.country-option').forEach(opt => {
        const c = (opt.dataset.country || '').toLowerCase();
        opt.hidden = !available.has(c);
        opt.classList.toggle('is-active', c === activeCountry);
      });
      if (countryDropdown) countryDropdown.hidden = available.size === 0;
    };

    const renderGallery = () => {
      const hasFilter = Boolean(activeTag || activeCountry);
      manifestoBlock?.classList.toggle('is-hidden', hasFilter);

      const filtered = allItems
        .filter(item => {
          // ИСКЛЮЧЕНИЕ: цветная Шри-Ланка (srilanka-color) скрыта из главной выдачи и всех тегов,
          // отображается только при выборе страны 'sri lanka'. Для ЧБ (b&w) исключений нет.
          if (item.project && (item.project.isBook || item.project.hidden)) return false;
          if (item.project && item.project.displayOnMain === false && activeCountry !== 'sri lanka') return false;
          if (activeTag && !item.tags.includes(activeTag)) return false;
          if (activeCountry && !item.countries.includes(activeCountry)) return false;
          return true;
        })
        .sort((a, b) => {
          const aBook = a.project && a.project.isBook ? 0 : 1;
          const bBook = b.project && b.project.isBook ? 0 : 1;
          return aBook - bBook;
        });

      if (!filtered.length) {
        gallery.innerHTML = '<p>no photos match this filter.</p>';
        return;
      }

      const tileHtml = item => `
        <figure class="tile${item.project && item.project.isBook ? ' is-book-tile' : ''}" data-key="${item.project.slug}-${item.frame}">
          <div class="tile-frame"
            style="--ratio: 4 / 3"
            data-speed="${item.speed}"
            data-slug="${item.project.slug}"
            data-title="${item.project.title}"
            data-frame="${item.frame}"
            data-filename="${getPhotoFilename(item.project, item.frame)}"
            data-tags="${item.tags.join(' · ')}"
            data-countries="${item.countries.join(', ')}"${item.project && item.project.isBook ? ` data-book-url="${getProjectHref(item.project)}"` : ''}>
            <img class="is-lazy" data-src="${item.src}" alt="${item.project.title} #${item.frame}" data-filename="${getPhotoFilename(item.project, item.frame)}" decoding="async">
          </div>
          <figcaption class="tile-meta">
            <a href="${getProjectHref(item.project)}">${item.project.title}</a>
            <div class="tile-tags">${item.tags.map(t => `<a class="tile-tag${activeTag === t ? ' is-active' : ''}" href="?tag=${encodeURIComponent(t)}" data-tile-tag="${t}">${t}</a>`).join('')}</div>
          </figcaption>
        </figure>
      `;

      const projectsCardHtml = `
        <figure class="tile tile-card-wrap" data-key="projects-index-card">
          <div class="tile-card">
            <h3 class="tile-card-title">projects</h3>
            <ul class="tile-card-list">
              ${projects.filter(p => !(p && (p.isBook || p.hidden))).map(p => `<li><a href="${getProjectHref(p)}">${p.title}</a></li>`).join('')}
            </ul>
          </div>
        </figure>
      `;

      const tileHtmlList = filtered.map(tileHtml);
      if (tileHtmlList.length >= 7) tileHtmlList.splice(7, 0, projectsCardHtml);
      else tileHtmlList.push(projectsCardHtml);

      gallery.innerHTML = '';
      ensureColumns(gallery, cols);
      appendTiles(gallery, tileHtmlList, cols);
      observeImages(gallery);
      registerParallax(gallery);
      startParallaxLoop();
    };

    const scrollToResults = instant => window.scrollTo({ top: 0, behavior: instant ? 'auto' : 'smooth' });
    const closeCountryMenu = () => { countryDropdown?.classList.remove('is-open'); countryToggle?.setAttribute('aria-expanded', 'false'); };

    countryToggle?.addEventListener('click', e => {
      e.stopPropagation();
      const isOpen = countryDropdown.classList.toggle('is-open');
      countryToggle.setAttribute('aria-expanded', String(isOpen));
    });

    countryMenu?.addEventListener('click', e => {
      const opt = e.target.closest('.country-option');
      if (!opt) return;
      const country = opt.dataset.country;
      activeCountry = activeCountry === country ? null : country;
      closeCountryMenu();
      if (isMobile()) setMobileMenuOpen(false);
      syncUrl();
      renderCountryState();
      renderGallery();
      scrollToResults(false);
    });

    document.addEventListener('click', e => { if (!e.target.closest('#country-dropdown')) closeCountryMenu(); });

    const applyTagFilter = tag => {
      if (!tag) return;
      activeTag = activeTag === tag ? null : tag;
      if (isMobile()) setMobileMenuOpen(false);
      syncUrl();
      renderTags();
      renderCountryState();
      renderGallery();
      scrollToResults(false);
    };

    tagList.addEventListener('click', e => {
      const btn = e.target.closest('[data-tag]');
      if (btn) applyTagFilter(btn.dataset.tag);
    });

    gallery.addEventListener('click', e => {
      const tagLink = e.target.closest('[data-tile-tag]');
      if (!tagLink || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      applyTagFilter(tagLink.dataset.tileTag);
    });

    clearBtn.addEventListener('click', () => {
      activeTag = null;
      activeCountry = null;
      closeCountryMenu();
      if (filterBar?.classList.contains('is-menu-open')) {
        setMobileMenuOpen(false);
      }
      syncUrl();
      renderTags();
      renderCountryState();
      renderGallery();
      scrollToResults(false);
    });

    const handleColsChange = () => {
      if (isMobile()) return;
      const nextCols = snapDesktopCols(colsRange.value) ?? 5;
      const changed = nextCols !== cols;
      cols = nextCols;
      colsRange.value = String(cols);
      applyGalleryCols(cols);
      persistCols();
      syncUrl();
      if (changed) renderGallery();
    };

    colsRange?.addEventListener('input', handleColsChange);
    colsRange?.addEventListener('change', handleColsChange);

    if (colsRange) {
      colsRange.min = '3';
      colsRange.max = '9';
      colsRange.step = '2';
      colsRange.value = String(cols);
    }
    applyGalleryCols(cols);

    MOBILE_QUERY.addEventListener?.('change', () => {
      if (!isMobile()) setMobileMenuOpen(false);
      cols = getEffectiveCols();
      if (colsRange) colsRange.value = String(cols);
      applyGalleryCols(cols);
      syncUrl();
      renderGallery();
    });

    const mobileBrand = document.querySelector('.mobile-brand');
    let burgerAnchorTop = null;
    let burgerTicking = false;

    const updateBurgerSticky = () => {
      burgerTicking = false;
      if (!burgerBtn) return;
      if (!isMobile()) {
        burgerBtn.classList.remove('is-stuck');
        burgerAnchorTop = null;
        return;
      }
      if (filterBar?.classList.contains('is-menu-open')) {
        burgerBtn.classList.add('is-stuck');
        return;
      }
      if (!burgerBtn.classList.contains('is-stuck')) {
        const rect = burgerBtn.getBoundingClientRect();
        if (rect.height > 0) {
          burgerAnchorTop = rect.top + window.scrollY;
        }
      }
      const threshold = burgerAnchorTop !== null ? burgerAnchorTop - 14 : (mobileBrand?.offsetHeight || 72);
      burgerBtn.classList.toggle('is-stuck', window.scrollY >= threshold);
    };

    const scheduleBurgerSticky = () => {
      if (burgerTicking) return;
      burgerTicking = true;
      requestAnimationFrame(updateBurgerSticky);
    };

    window.addEventListener('scroll', scheduleBurgerSticky, { passive: true });
    window.addEventListener('resize', () => {
      burgerBtn?.classList.remove('is-stuck');
      burgerAnchorTop = null;
      scheduleBurgerSticky();
    }, { passive: true });

    renderTags();
    renderCountryState();
    renderGallery();
    requestAnimationFrame(updateBurgerSticky);
    if (activeTag || activeCountry) requestAnimationFrame(() => scrollToResults(true));

    document.getElementById('lightbox')?.addEventListener('click', e => {
      const tagLink = e.target.closest('[data-lb-tag]');
      const countryLink = e.target.closest('[data-lb-country]');
      if (!tagLink && !countryLink) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      document.getElementById('lightbox')?.classList.remove('active');
      if (tagLink) {
        applyTagFilter(tagLink.dataset.lbTag);
      } else if (countryLink) {
        activeCountry = activeCountry === countryLink.dataset.lbCountry ? null : countryLink.dataset.lbCountry;
        closeCountryMenu();
        syncUrl();
        renderCountryState();
        renderGallery();
        scrollToResults(false);
      }
    }, true);

    getHomeSlideshowItems = () => {
      const domFrames = [...document.querySelectorAll('#home-gallery .tile-frame')];
      if (domFrames.length) {
        return domFrames.map(el => {
          const img = el.querySelector('img');
          const slug = el.dataset.slug || '';
          const frameNum = Number(el.dataset.frame || 0) || 1;
          return {
            src: img?.getAttribute('src') || img?.dataset.src || '',
            alt: img?.getAttribute('alt') || `${el.dataset.title || ''} #${frameNum}`,
            title: el.dataset.title || '',
            href: slug ? `project.html?p=${slug}#${encodeURIComponent(frameNum)}` : '#',
            tags: (el.dataset.tags || '').split('·').map(s => s.trim()).filter(Boolean),
            countries: (el.dataset.countries || '').split(',').map(s => s.trim()).filter(Boolean),
            frame: frameNum
          };
        });
      }

      const currentParams = new URLSearchParams(location.search);
      const urlTag = (currentParams.get('tag') || currentParams.get('tags') || '').split(',')[0].trim() || null;
      const urlCountry = (currentParams.get('country') || '').trim().toLowerCase() || null;
      const tag = activeTag || urlTag;
      const country = activeCountry || urlCountry;

      return allItems
        .filter(item => {
          if (item.project && item.project.displayOnMain === false && country !== 'sri lanka') return false;
          if (tag && !(item.tags || []).includes(tag)) return false;
          if (country && !(item.countries || []).map(c => String(c).toLowerCase()).includes(country)) return false;
          return true;
        })
        .map(item => ({
          src: item.src,
          alt: `${item.project.title} #${item.frame}`,
          title: item.project.title,
          href: `project.html?p=${item.project.slug}#${encodeURIComponent(item.frame)}`,
          tags: item.tags || [],
          countries: item.countries || [],
          pIdx: item.pIdx,
          frame: item.frame
        }));
    };
  }

  if (page === 'project') {
    const slug = params.get('p') || projects[0]?.slug;
    const idx = Math.max(0, projects.findIndex(p => p.slug === slug));
    const p = projects[idx];
    if (!p) return;

    const visibleProjects = projects.filter(item => !(item && (item.isBook || item.hidden)));
    const navList = visibleProjects.length ? visibleProjects : projects;
    const navIdx = Math.max(0, navList.findIndex(item => item.slug === p.slug));
    const prevP = navList[(navIdx - 1 + navList.length) % navList.length];
    const nextP = navList[(navIdx + 1) % navList.length];

    document.title = `${p.title} — Karachinsky Photo`;
    document.getElementById('project-title').textContent = p.title;
    document.getElementById('project-desc').textContent = p.manifesto;
    document.getElementById('project-tags').innerHTML = (p.tags || [])
      .map(t => `<a class="tag-btn" href="index.html?tag=${encodeURIComponent(t)}">${t}</a>`)
      .join('');
    document.getElementById('project-pager').innerHTML =
      `<a href="project.html?p=${prevP.slug}">&larr; ${prevP.title}</a> · <a href="project.html?p=${nextP.slug}">${nextP.title} &rarr;</a>`;

    const isOverlayOpen = () => {
      const lbActive = document.getElementById('lightbox')?.classList.contains('active');
      const ssActive = document.getElementById('slideshow')?.classList.contains('active');
      return Boolean(lbActive || ssActive);
    };

    const isTypingTarget = el => {
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    document.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isOverlayOpen() || isTypingTarget(e.target)) return;
      if (e.key === 'ArrowRight' && nextP) {
        e.preventDefault();
        location.href = `project.html?p=${nextP.slug}`;
      } else if (e.key === 'ArrowLeft' && prevP) {
        e.preventDefault();
        location.href = `project.html?p=${prevP.slug}`;
      }
    });

    const hashFrame = (location.hash || '').replace(/^#/, '').trim();
    const targetFrameNum = Number(hashFrame || params.get('frame') || '');
    const validTargetFrame = Number.isInteger(targetFrameNum) && targetFrameNum >= 1 && targetFrameNum <= p.count ? targetFrameNum : null;

    const projectGallery = document.getElementById('project-gallery');
    const projCols = isMobile() ? 1 : 5;
    projectGallery.style.setProperty('--cols', String(projCols));
    const tileHtmlList = Array.from({ length: p.count }, (_, i) => i + 1).map(n => {
      const frameCountries = (p.photoCountries && p.photoCountries[String(n)]) || p.countries || [];
      const isTarget = validTargetFrame === n;
      return `
        <figure class="tile${isTarget ? ' is-target-frame' : ''}" id="frame-${n}">
          <div class="tile-frame"
            style="--ratio: 4 / 3"
            data-speed="${0.15 + ((n % 4) * 0.03)}"
            data-slug="${p.slug}"
            data-title="${p.title}"
            data-frame="${n}"
            data-filename="${getPhotoFilename(p, n)}"
            data-tags="${((p.photoTags && p.photoTags[String(n)]) || p.tags || []).join(' · ')}"
            data-countries="${frameCountries.join(', ')}">
            <img class="is-lazy" data-src="${getPhotoSrc(p, n)}" alt="${p.title} #${n}" decoding="async">
          </div>
        </figure>
      `;
    });
    appendTiles(projectGallery, tileHtmlList, projCols);

    observeImages(projectGallery);
    registerParallax(projectGallery);
    startParallaxLoop();

    if (params.has('frame')) {
      const cleanParams = new URLSearchParams(location.search);
      cleanParams.delete('frame');
      const qs = cleanParams.toString();
      const hash = validTargetFrame ? `#${encodeURIComponent(validTargetFrame)}` : location.hash;
      history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${hash}`);
    }

    if (validTargetFrame) {
      requestAnimationFrame(() => {
        const targetEl = document.getElementById(`frame-${validTargetFrame}`);
        const barHeight = document.querySelector('.filter-bar')?.offsetHeight || 0;
        if (targetEl) {
          const y = targetEl.getBoundingClientRect().top + window.scrollY - barHeight - 16;
          window.scrollTo({ top: Math.max(0, y), behavior: 'auto' });
        }
      });
    }
  }

  let scrollDebounce = null;
  window.addEventListener('scroll', () => {
    if (scrollDebounce) return;
    scrollDebounce = requestAnimationFrame(() => { scrollDebounce = null; startParallaxLoop(); });
  }, { passive: true });
  window.addEventListener('resize', startParallaxLoop, { passive: true });

  initLightbox();

  // Slideshow (macOS Preview-like interval, ordered across projects/frames or scoped to current project)
  const initSlideshow = () => {
    const ss = document.getElementById('slideshow');
    const ssImg = document.getElementById('slideshow-img');
    const closeBtn = document.getElementById('slideshow-close');
    const openBtn = document.getElementById('slideshow-btn');
    const filtersWrap = ss?.querySelector('.slideshow-filters');
    const filterBtns = [...document.querySelectorAll('[data-ss-filter]')];
    const speedBtns = [...document.querySelectorAll('[data-ss-speed]')];
    if (!ss || !ssImg || !openBtn) return;

    let intervalMs = 3000;
    const allOrderedItems = [];
    projects.forEach((p, pIdx) => {
      if (p && (p.isBook || p.hidden)) return;
      const countries = p.countries || [];
      const ssCount = p.isBook ? 1 : p.count;
      for (let num = 1; num <= ssCount; num += 1) {
        const frameCountries = (p.photoCountries && p.photoCountries[String(num)]) || countries;
        const ssSrc = p.isBook ? (p.previewSrc || 's/book/mockup-pair.jpg') : getPhotoSrc(p, num);
        const ssHref = p.isBook ? (p.url || 'book.html') : `project.html?p=${p.slug}#${encodeURIComponent(num)}`;
        allOrderedItems.push({
          slug: p.slug,
          src: ssSrc,
          alt: `${p.title} #${num}`,
          title: p.title,
          href: ssHref,
          tags: (p.photoTags && p.photoTags[String(num)]) || p.tags || [],
          countries: frameCountries,
          pIdx,
          frame: num,
          displayOnMain: p.displayOnMain !== false
        });
      }
    });

    const getProjectItems = () => {
      const isProjectPage = page === 'project' || Boolean(document.getElementById('project-gallery'));
      if (!isProjectPage) return null;

      const slug = (params.get('p') || '').trim();
      let p = slug ? projects.find(item => item.slug === slug) : null;
      if (!p) {
        const firstFrame = document.querySelector('#project-gallery .tile-frame[data-slug]');
        const domSlug = firstFrame?.dataset.slug;
        if (domSlug) p = projects.find(item => item.slug === domSlug) || null;
      }
      if (!p && slug) {
        p = projects[0] || null;
      }

      if (p) {
        const countries = p.countries || [];
        const list = [];
        for (let num = 1; num <= p.count; num += 1) {
          const frameCountries = (p.photoCountries && p.photoCountries[String(num)]) || countries;
          list.push({
            src: getPhotoSrc(p, num),
            alt: `${p.title} #${num}`,
            title: p.title,
            href: `project.html?p=${p.slug}#${encodeURIComponent(num)}`,
            tags: (p.photoTags && p.photoTags[String(num)]) || p.tags || [],
            countries: frameCountries,
            frame: num
          });
        }
        return list;
      }

      const domFrames = [...document.querySelectorAll('#project-gallery .tile-frame')];
      if (domFrames.length) {
        domFrames.sort((a, b) => Number(a.dataset.frame || 0) - Number(b.dataset.frame || 0));
        return domFrames.map(el => {
          const img = el.querySelector('img');
          const frameNum = Number(el.dataset.frame || 0) || 1;
          const pSlug = el.dataset.slug || '';
          return {
            src: img?.dataset.src || img?.getAttribute('src') || '',
            alt: img?.getAttribute('alt') || `#${frameNum}`,
            title: el.dataset.title || '',
            href: pSlug ? `project.html?p=${pSlug}#${encodeURIComponent(frameNum)}` : '#',
            tags: (el.dataset.tags || '').split('·').map(s => s.trim()).filter(Boolean),
            countries: (el.dataset.countries || '').split(',').map(s => s.trim()).filter(Boolean),
            frame: frameNum
          };
        });
      }
      return [];
    };

    let activeProjectItems = getProjectItems();

    let activeFilter = null; // null = all, 'bw' = b&w, 'color' = color
    let queue = [];
    let idx = 0;
    let timerId = null;
    let suppressFullscreenClose = false;

    let homeFilteredItems = null;

    const getHomeFilteredItemsFallback = () => {
      const domFrames = [...document.querySelectorAll('#home-gallery .tile-frame')];
      if (domFrames.length) {
        return domFrames.map(el => {
          const img = el.querySelector('img');
          const slug = el.dataset.slug || '';
          const frameNum = Number(el.dataset.frame || 0) || 1;
          return {
            src: img?.getAttribute('src') || img?.dataset.src || '',
            alt: img?.getAttribute('alt') || `${el.dataset.title || ''} #${frameNum}`,
            title: el.dataset.title || '',
            href: slug ? `project.html?p=${slug}#${encodeURIComponent(frameNum)}` : '#',
            tags: (el.dataset.tags || '').split('·').map(s => s.trim()).filter(Boolean),
            countries: (el.dataset.countries || '').split(',').map(s => s.trim()).filter(Boolean),
            frame: frameNum
          };
        });
      }

      const currentParams = new URLSearchParams(location.search);
      const tag = (currentParams.get('tag') || currentParams.get('tags') || '').split(',')[0].trim() || null;
      const country = (currentParams.get('country') || '').trim().toLowerCase() || null;
      if (!tag && !country) return null;

      return allOrderedItems.filter(item => {
        // ИСКЛЮЧЕНИЕ: цветная Шри-Ланка (srilanka-color) показывается только при фильтре страны 'sri lanka'.
        if (item.displayOnMain === false && country !== 'sri lanka') return false;
        if (tag && !(item.tags || []).includes(tag)) return false;
        if (country && !(item.countries || []).map(c => String(c).toLowerCase()).includes(country)) return false;
        return true;
      });
    };

    const getSourcePool = () => {
      if (Array.isArray(activeProjectItems)) return activeProjectItems;
      if (Array.isArray(homeFilteredItems)) return homeFilteredItems;
      return allOrderedItems;
    };

    const matchesFilter = item => {
      if (Array.isArray(activeProjectItems)) return true;
      if (!activeFilter) return true;
      const tags = item.tags || [];
      if (activeFilter === 'bw') return tags.includes('b&w');
      if (activeFilter === 'color') return tags.includes('color');
      return true;
    };

    const rebuildQueue = (keepSrc = null) => {
      queue = getSourcePool().filter(matchesFilter);
      if (!queue.length) {
        ssImg.removeAttribute('src');
        ssImg.alt = '';
        idx = 0;
        return;
      }
      const found = keepSrc ? queue.findIndex(item => item.src === keepSrc) : -1;
      idx = found >= 0 ? found : 0;
    };

    const syncFilterButtons = () => {
      if (filtersWrap) {
        filtersWrap.style.display = Array.isArray(activeProjectItems) ? 'none' : '';
      }
      const currentState = activeFilter || 'all';
      filterBtns.forEach(btn => {
        const kind = btn.dataset.ssFilter;
        btn.classList.toggle('is-active', currentState === kind);
      });
    };

    const syncSpeedButtons = () => {
      speedBtns.forEach(btn => {
        btn.classList.toggle('is-active', Number(btn.dataset.ssSpeed) === intervalMs);
      });
    };

    const showAt = nextIdx => {
      if (!queue.length) return;
      // Explicit wrap-around so the last photo loops back to the first
      idx = nextIdx >= queue.length ? 0 : (nextIdx < 0 ? queue.length - 1 : nextIdx);
      const current = queue[idx];
      ssImg.src = current.src;
      ssImg.alt = current.alt;
      if (queue.length > 1) {
        const nextItem = queue[(idx + 1) % queue.length];
        if (nextItem?.src) {
          const preload = new Image();
          preload.src = nextItem.src;
        }
      }
    };

    const stopTimer = () => {
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
    };

    const startTimer = () => {
      stopTimer();
      timerId = setInterval(() => {
        if (!ss.classList.contains('active')) return;
        showAt(idx + 1);
      }, intervalMs);
    };

    const requestFullscreenSafe = async () => {
      try {
        if (!document.fullscreenElement && ss.requestFullscreen) {
          await ss.requestFullscreen();
        }
      } catch {}
    };

    const exitFullscreenSafe = async () => {
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      } catch {}
    };

    const openSlideshow = () => {
      activeProjectItems = getProjectItems();
      homeFilteredItems = Array.isArray(activeProjectItems)
        ? null
        : (typeof getHomeSlideshowItems === 'function' ? getHomeSlideshowItems() : getHomeFilteredItemsFallback());
      activeFilter = null;
      syncFilterButtons();
      syncSpeedButtons();
      rebuildQueue();
      ss.classList.add('active');
      showAt(0);
      requestFullscreenSafe();
      startTimer();
    };

    const closeSlideshow = ({ keepFullscreen = false } = {}) => {
      stopTimer();
      ss.classList.remove('active');
      if (!keepFullscreen) exitFullscreenSafe();
    };

    openBtn.addEventListener('click', openSlideshow);
    closeBtn?.addEventListener('click', closeSlideshow);

    filterBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.ssFilter;
        const currentSrc = ssImg.getAttribute('src') || null;
        if (kind === 'all') {
          activeFilter = null;
        } else {
          activeFilter = activeFilter === kind ? null : kind;
        }
        syncFilterButtons();
        rebuildQueue(currentSrc);
        if (queue.length && !ssImg.getAttribute('src')) showAt(0);
        startTimer();
      });
    });

    speedBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMs = Number(btn.dataset.ssSpeed);
        if (!Number.isFinite(nextMs) || nextMs <= 0) return;
        intervalMs = nextMs;
        syncSpeedButtons();
        startTimer();
      });
    });

    document.addEventListener('keydown', e => {
      if (!ss.classList.contains('active')) return;
      if (e.key === 'Escape') closeSlideshow();
      if (e.key === 'ArrowRight') {
        showAt(idx + 1);
        startTimer();
      }
      if (e.key === 'ArrowLeft') {
        showAt(idx - 1);
        startTimer();
      }
    });

    ssImg.addEventListener('click', e => {
      e.stopPropagation();
      if (!ss.classList.contains('active') || !queue.length) return;
      const current = queue[idx];
      const lbList = queue.map(item => ({
        src: item.src,
        alt: item.alt,
        title: item.title,
        href: item.href,
        frame: String(item.frame || ''),
        tags: (item.tags || []).join(' · '),
        countries: (item.countries || []).join(', ')
      }));
      suppressFullscreenClose = true;
      closeSlideshow({ keepFullscreen: false });
      if (typeof openLightboxDirect === 'function') {
        openLightboxDirect(lbList, idx);
      } else if (current) {
        location.href = current.href;
      }
      setTimeout(() => { suppressFullscreenClose = false; }, 100);
    });

    document.addEventListener('fullscreenchange', () => {
      if (suppressFullscreenClose) return;
      if (!document.fullscreenElement && ss.classList.contains('active')) {
        stopTimer();
        ss.classList.remove('active');
      }
    });
  };

  initSlideshow();


  if (page === 'duo' && isMobile()) {
    location.replace('index.html');
    return;
  }

  if (page === 'duo') {
    const filterBar = document.querySelector('.filter-bar');
    const burgerBtn = document.getElementById('burger-btn');
    const reshuffleBtn = document.getElementById('duo-reshuffle');
    const stage = document.getElementById('duo-stage');
    const diptychEl = document.getElementById('duo-diptych');
    const statusEl = document.getElementById('duo-status');
    const prevBtn = document.getElementById('prev');
    const nextBtn = document.getElementById('next');

    const panels = {
      left: {
        img: document.getElementById('duo-left-img'),
        frame: document.getElementById('duo-left-frame'),
        link: document.getElementById('duo-left-link')
      },
      right: {
        img: document.getElementById('duo-right-img'),
        frame: document.getElementById('duo-right-frame'),
        link: document.getElementById('duo-right-link')
      }
    };

    const setMobileMenuOpen = open => {
      filterBar?.classList.toggle('is-menu-open', open);
      burgerBtn?.setAttribute('aria-expanded', String(open));
      if (isMobile()) {
        document.documentElement.style.overflow = open ? 'hidden' : '';
        document.body.style.overflow = open ? 'hidden' : '';
      } else {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
      }
    };

    burgerBtn?.addEventListener('click', () => {
      setMobileMenuOpen(!filterBar?.classList.contains('is-menu-open'));
    });

    const catalogPool = [];
    projects.forEach(p => {
      if (!p || p.isBook || p.hidden) return;
      for (let num = 1; num <= p.count; num += 1) {
        catalogPool.push({
          key: `${p.slug}#${num}`,
          src: getPhotoSrc(p, num),
          frame: num,
          filename: getPhotoFilename(p, num),
          projectTitle: p.title,
          slug: p.slug,
          href: `project.html?p=${p.slug}#${encodeURIComponent(num)}`,
          orientation: null
        });
      }
    });

    const probeOrientation = item => new Promise(resolve => {
      if (item.orientation) {
        resolve(item.orientation);
        return;
      }
      const probe = new Image();
      probe.decoding = 'async';
      probe.onload = () => {
        item.orientation = probe.naturalHeight >= probe.naturalWidth ? 'vertical' : 'horizontal';
        resolve(item.orientation);
      };
      probe.onerror = () => {
        item.orientation = 'missing';
        resolve(item.orientation);
      };
      probe.src = item.src;
    });

    const pickRandomPair = async (usedKeys = new Set(), prevKeys = new Set()) => {
      const collectVerticals = async (items, forbiddenKeys, verticals, seenKeys) => {
        for (const item of items) {
          if (seenKeys.has(item.key) || forbiddenKeys.has(item.key)) continue;
          seenKeys.add(item.key);
          const orient = await probeOrientation(item);
          if (orient === 'vertical') {
            verticals.push(item);
            if (verticals.length >= 2) return true;
          }
        }
        return false;
      };

      const verticals = [];
      const seenKeys = new Set();

      // Pass 1: fresh photos not in usedKeys and not in previous diptych
      const freshPool = shuffle(catalogPool.filter(it => !usedKeys.has(it.key) && !prevKeys.has(it.key)));
      if (await collectVerticals(freshPool, prevKeys, verticals, seenKeys)) {
        return { orientation: 'vertical', pair: [verticals[0], verticals[1]] };
      }

      // Pass 2: allow previously used keys, still excluding previous diptych so both photos change
      const nonPrevPool = shuffle(catalogPool.filter(it => !prevKeys.has(it.key)));
      if (await collectVerticals(nonPrevPool, prevKeys, verticals, seenKeys)) {
        return { orientation: 'vertical', pair: [verticals[0], verticals[1]] };
      }

      // Pass 3: fallback if fewer than 2 distinct vertical photos exist outside prevKeys
      const anyPool = shuffle(catalogPool.slice());
      await collectVerticals(anyPool, new Set(), verticals, seenKeys);

      const a = verticals[0] || anyPool[0] || catalogPool[0];
      const b = verticals.find(v => v.key !== a?.key) || anyPool.find(it => it.key !== a?.key) || a;
      return { orientation: 'vertical', pair: [a, b] };
    };

    const historyDiptychs = [];
    let pointer = -1;
    const usedKeys = new Set();
    let busy = false;

    const applyPanel = (side, item) => {
      const p = panels[side];
      if (!p || !item) return;
      p.img.src = item.src;
      p.img.alt = `${item.projectTitle} #${item.frame}`;
      if (p.frame) p.frame.textContent = `#${item.frame}`;
      if (p.link) {
        p.link.textContent = item.projectTitle;
        p.link.href = item.href;
      }
    };

    const syncPairUrl = pair => {
      if (!pair || !pair[0] || !pair[1]) return;
      const l = `${pair[0].slug}.${pair[0].frame}`;
      const r = `${pair[1].slug}.${pair[1].frame}`;
      const qs = `?l=${encodeURIComponent(l)}&r=${encodeURIComponent(r)}`;
      history.replaceState(null, '', `${location.pathname}${qs}`);
    };

    const parsePairItem = token => {
      if (!token) return null;
      const idx = token.lastIndexOf('.');
      if (idx === -1) return null;
      const slug = token.slice(0, idx);
      const frame = Number(token.slice(idx + 1));
      if (!slug || !Number.isInteger(frame) || frame < 1) return null;
      return catalogPool.find(it => it.slug === slug && it.frame === frame) || null;
    };

    const renderSpread = spread => {
      if (!spread || !diptychEl) return;
      diptychEl.classList.add('is-vertical');
      diptychEl.classList.remove('is-horizontal');
      applyPanel('left', spread.pair[0]);
      applyPanel('right', spread.pair[1]);
      syncPairUrl(spread.pair);
      if (statusEl) {
        statusEl.textContent = `duo · ${pointer + 1} / ${Math.max(1, historyDiptychs.length)}`;
      }
    };

    const goNext = async ({ forceFresh = false } = {}) => {
      if (busy || !catalogPool.length) return;
      if (!forceFresh && pointer + 1 < historyDiptychs.length) {
        pointer += 1;
        renderSpread(historyDiptychs[pointer]);
        return;
      }
      busy = true;
      try {
        if (usedKeys.size > catalogPool.length * 0.75) usedKeys.clear();
        const prevSpread = historyDiptychs[historyDiptychs.length - 1];
        const prevKeys = new Set((prevSpread?.pair || []).map(it => it?.key).filter(Boolean));
        const spread = await pickRandomPair(usedKeys, prevKeys);
        spread.pair.forEach(it => usedKeys.add(it.key));
        historyDiptychs.push(spread);
        pointer = historyDiptychs.length - 1;
        renderSpread(spread);
      } finally {
        busy = false;
      }
    };

    const goPrev = () => {
      if (busy || pointer <= 0) return;
      pointer -= 1;
      renderSpread(historyDiptychs[pointer]);
    };

    prevBtn?.addEventListener('click', e => { e.stopPropagation(); goPrev(); });
    nextBtn?.addEventListener('click', e => { e.stopPropagation(); goNext(); });
    if (reshuffleBtn) reshuffleBtn.style.display = 'none';

    document.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      }
    });

    let sx = 0, sy = 0, tracking = false;
    stage?.addEventListener('touchstart', e => {
      if (!e.touches || e.touches.length !== 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });
    stage?.addEventListener('touchend', e => {
      if (!tracking) return;
      tracking = false;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (dx < 0) goNext();
        else goPrev();
      }
    }, { passive: true });

    const initLeft = parsePairItem(params.get('l'));
    const initRight = parsePairItem(params.get('r'));
    if (initLeft && initRight) {
      const initialSpread = { orientation: 'vertical', pair: [initLeft, initRight] };
      usedKeys.add(initLeft.key);
      usedKeys.add(initRight.key);
      historyDiptychs.push(initialSpread);
      pointer = 0;
      renderSpread(initialSpread);
    } else {
      goNext({ forceFresh: true });
    }
  }

  if (page === 'info') {
    const planeEls = [...document.querySelectorAll('.info-spinner-plane')];
    const planes = planeEls.map(el => ({
      el,
      seed: Number(el.dataset.seed || 0),
      speed: Number(el.dataset.speed || 0.014),
      dir: Number(el.dataset.dir || 1),
      opacity: Number(el.dataset.opacity || 1)
    }));

    if (planes.length) {
      const syncPlaneSizes = () => {
        const vw = window.innerWidth || 1440;
        for (const p of planes) {
          const img = p.el.querySelector('img');
          if (!img) continue;
          const nw = img.naturalWidth || 1000;
          const nh = img.naturalHeight || 1000;
          const ratio = nw / nh;
          const w = vw;
          const h = w / ratio;
          p.el.style.width = `${w.toFixed(1)}px`;
          p.el.style.height = `${h.toFixed(1)}px`;
          p.el.style.opacity = String(p.opacity);
        }
      };

      planes.forEach(p => {
        const img = p.el.querySelector('img');
        if (img && !img.complete) img.addEventListener('load', syncPlaneSizes, { once: true });
      });
      syncPlaneSizes();
      window.addEventListener('resize', syncPlaneSizes, { passive: true });

      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      let elapsed = 0;
      let lastTs = null;
      let rafId = null;

      const tick = ts => {
        rafId = null;
        if (lastTs !== null) elapsed += ts - lastTs;
        lastTs = ts;
        for (const p of planes) {
          const deg = p.seed + p.dir * elapsed * p.speed;
          p.el.style.transform = `translate(-50%, -50%) rotateY(${deg.toFixed(2)}deg)`;
        }
        if (!reduced && !document.hidden) rafId = requestAnimationFrame(tick);
      };

      const startSpinner = () => {
        if (reduced || document.hidden || rafId !== null) return;
        lastTs = null;
        rafId = requestAnimationFrame(tick);
      };

      const stopSpinner = () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        lastTs = null;
      };

      if (reduced) {
        for (const p of planes) p.el.style.transform = `translate(-50%, -50%) rotateY(${p.seed}deg)`;
      } else {
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) stopSpinner();
          else startSpinner();
        });
        startSpinner();
      }
    }
  }
})();

/* === LIGHTBOX TRANSITION === */
(() => {
  const lbImg = document.getElementById('lightbox-img');
  if (lbImg) {
    let lastSrc = lbImg.getAttribute('src') || '';
    const obs = new MutationObserver(() => {
      const nextSrc = lbImg.getAttribute('src') || '';
      if (nextSrc && nextSrc !== lastSrc) {
        lastSrc = nextSrc;
        lbImg.classList.add('is-switching');
        requestAnimationFrame(() => {
          setTimeout(() => lbImg.classList.remove('is-switching'), 45);
        });
      }
    });
    obs.observe(lbImg, { attributes: true, attributeFilter: ['src'] });
  }
})();


  // Scroll-driven whiten for sticky filter-bar over photo stream
  (function initFilterBarScrollWhiten() {
    const bar = document.querySelector('.filter-bar');
    if (!bar) return;
    let ticking = false;
    const update = () => {
      ticking = false;
      const threshold = 48;
      const scrolled = (window.scrollY || window.pageYOffset || 0) > threshold;
      bar.classList.toggle('is-scrolled', scrolled);
    };
    window.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  })();
