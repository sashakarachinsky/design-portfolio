(() => {
  const projects = window.PROJECTS || [];
  const params = new URLSearchParams(location.search);
  const page = document.body.dataset.page;
  const EASE_LERP = 0.085;
  const ALLOWED_COLS = [3, 6, 9, 12];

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
      for (let num = 1; num <= p.count; num += 1) {
        const frameCountries = (p.photoCountries && p.photoCountries[String(num)]) || p.countries || [];
        list.push({
          src: `${p.dir}/${num}.jpg`,
          project: p,
          pIdx,
          frame: num,
          tags: p.tags || [],
          countries: frameCountries,
          speed: 0.14 + ((counter % 5) * 0.03)
        });
        counter += 1;
      }
    });
    return shuffle(list);
  };

  const parallaxState = {
    targets: [],
    rafId: null
  };

  const registerParallax = galleryEl => {
    if (!galleryEl) return;
    const frames = [...galleryEl.querySelectorAll('.tile-frame')];
    parallaxState.targets = frames.map(frame => {
      const img = frame.querySelector('img');
      const speed = Number(frame.dataset.speed || 0.16);
      return { frame, img, speed, currentY: 0, targetY: 0 };
    });
  };

  const tickParallax = () => {
    const vh = window.innerHeight || 900;
    let needsMore = false;

    for (const item of parallaxState.targets) {
      if (!item.img || !item.frame.isConnected) continue;
      const rect = item.frame.getBoundingClientRect();
      if (rect.bottom < -220 || rect.top > vh + 220) continue;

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

    if (needsMore) {
      parallaxState.rafId = requestAnimationFrame(tickParallax);
    } else {
      parallaxState.rafId = null;
    }
  };

  const startParallaxLoop = () => {
    if (!parallaxState.rafId) {
      parallaxState.rafId = requestAnimationFrame(tickParallax);
    }
  };


  const getColumnCount = galleryEl => {
    const val = Number(getComputedStyle(galleryEl).getPropertyValue('--cols'));
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 6;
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
    htmlList.forEach((html, i) => {
      tpl.innerHTML = html.trim();
      const node = tpl.content.firstElementChild;
      if (!node) return;
      cols[i % cols.length].appendChild(node);
    });
  };

  const RATIOS = ['3 / 2', '2 / 3', '4 / 3', '16 / 10', '4 / 5'];
  const ratioForKey = key => {
    let h = 0;
    for (let i = 0; i < key.length; i += 1) {
      h = ((h << 5) - h + key.charCodeAt(i)) | 0;
    }
    return RATIOS[Math.abs(h) % RATIOS.length];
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
    if (typeof img.decode === 'function') {
      img.decode().then(finish).catch(finish);
    } else {
      finish();
    }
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

  const observeImages = container => {
    if (!container) return;
    const imgs = container.querySelectorAll('img[data-src]');
    imgs.forEach(img => {
      if (imageObserver) {
        imageObserver.observe(img);
      } else {
        img.src = img.dataset.src;
        img.removeAttribute('data-src');
        img.classList.add('is-loaded');
        img.closest('.tile-frame')?.classList.add('is-loaded');
      }
    });
  };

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
      if (lbProjectLink) {
        lbProjectLink.textContent = current.title;
        lbProjectLink.href = current.href;
      }
      if (lbFrame) {
        lbFrame.textContent = current.frame ? `#${current.frame}` : '';
      }
      if (current.frame) {
        const cleanParams = new URLSearchParams(location.search);
        cleanParams.delete('frame');
        const qs = cleanParams.toString();
        history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}#${encodeURIComponent(current.frame)}`);
      }
      if (lbDetails) {
        const tagList = (current.tags || '')
          .split('·')
          .map(s => s.trim())
          .filter(Boolean);
        const countryList = (current.countries || '')
          .split(',')
          .map(s => s.trim())
          .filter(Boolean);

        const nodes = [];
        tagList.forEach(t => {
          nodes.push(`<a class="lb-meta-link" href="index.html?tag=${encodeURIComponent(t)}" data-lb-tag="${t}">${t}</a>`);
        });
        countryList.forEach(c => {
          nodes.push(`<a class="lb-meta-link" href="index.html?country=${encodeURIComponent(c)}" data-lb-country="${c}">${c}</a>`);
        });
        lbDetails.innerHTML = nodes.join('<span class="lb-meta-sep">·</span>');
      }
    };

    const open = (list, i) => {
      items = list;
      idx = i;
      renderCurrent();
      lb.classList.add('active');
    };

    const step = d => {
      if (!items.length) return;
      idx = (idx + d + items.length) % items.length;
      renderCurrent();
    };

    document.addEventListener('click', e => {
      const frame = e.target.closest('.tile-frame');
      if (!frame) return;
      const gallery = frame.closest('.gallery');
      if (!gallery) return;
      let frames = [...gallery.querySelectorAll('.tile-frame')];
      if (page === 'project') {
        frames.sort((a, b) => Number(a.dataset.frame || 0) - Number(b.dataset.frame || 0));
      }
      const list = frames.map(el => {
        const img = el.querySelector('img');
        const slug = el.dataset.slug || '';
        const frameNum = el.dataset.frame || '';
        const directHref = slug ? `project.html?p=${slug}${frameNum ? `#${encodeURIComponent(frameNum)}` : ''}` : '#';
        return {
          src: img?.getAttribute('src') || img?.dataset.src || '',
          alt: img?.getAttribute('alt') || '',
          title: el.dataset.title || '',
          href: directHref,
          directHref,
          frame: frameNum,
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
          if (tag) {
            const url = new URL(location.href);
            url.searchParams.set('tag', tag);
            location.href = url.toString();
          } else if (country) {
            const url = new URL(location.href);
            url.searchParams.set('country', country);
            location.href = url.toString();
          }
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
  };

  if (page === 'home') {
    const nav = document.getElementById('series-nav');
    const tagList = document.getElementById('tag-list');
    const filterBar = document.querySelector('.filter-bar');
    const manifestoBlock = document.getElementById('manifesto-block');
    const gallery = document.getElementById('home-gallery');
    const clearBtn = document.getElementById('clear-tags');
    const colsRange = document.getElementById('cols-range');


    const burgerBtn = document.getElementById('burger-btn');
    burgerBtn?.addEventListener('click', () => {
      const isOpen = filterBar.classList.toggle('is-menu-open');
      burgerBtn.setAttribute('aria-expanded', String(isOpen));
    });

    const countryDropdown = document.getElementById('country-dropdown');
    const countryToggle = document.getElementById('country-toggle');
    const countryLabel = document.getElementById('country-label');
    const countryMenu = document.getElementById('country-menu');

    const MOBILE_QUERY = window.matchMedia('(max-width: 768px)');
    const isMobileCols = () => MOBILE_QUERY.matches;
    const MOBILE_ALLOWED_COLS = [1, 2, 3];
    const STORAGE_KEY = isMobileCols() ? 'karachinsky_cols_mobile' : 'karachinsky_cols';
    const defaultCols = isMobileCols() ? 2 : 3;

    const rawTag = (params.get('tag') || params.get('tags') || '').split(',')[0].trim();
    let activeTag = rawTag || null;

    const rawCountry = (params.get('country') || '').trim().toLowerCase();
    let activeCountry = rawCountry || null;

    const getAllowedCols = () => (isMobileCols() ? MOBILE_ALLOWED_COLS : ALLOWED_COLS);

    const snapCols = val => {
      const n = Number(val);
      if (!Number.isFinite(n)) return null;
      const pool = getAllowedCols();
      let best = pool[0];
      let bestDist = Math.abs(n - best);
      for (const c of pool) {
        const d = Math.abs(n - c);
        if (d < bestDist) {
          best = c;
          bestDist = d;
        }
      }
      return best;
    };

    const syncSliderBounds = () => {
      if (!colsRange) return;
      if (isMobileCols()) {
        colsRange.min = '1';
        colsRange.max = '3';
        colsRange.step = '1';
      } else {
        colsRange.min = '3';
        colsRange.max = '12';
        colsRange.step = '3';
      }
    };

    const savedCols = (() => {
      try {
        return snapCols(localStorage.getItem(STORAGE_KEY));
      } catch {
        return null;
      }
    })();

    let cols = snapCols(params.get('cols')) ?? savedCols ?? defaultCols;

    const persistCols = () => {
      try {
        localStorage.setItem(STORAGE_KEY, String(cols));
      } catch {
        // ignore storage errors
      }
    };

    const allItems = buildItems();
    const allTags = [...new Set(projects.flatMap(p => p.tags || []))];

    nav.innerHTML = projects
      .map(p => `<a href="project.html?p=${p.slug}">${p.title}</a>`)
      .join('');

    const syncUrl = () => {
      const nextParams = new URLSearchParams();
      if (activeTag) nextParams.set('tag', activeTag);
      if (activeCountry) nextParams.set('country', activeCountry);
      if (cols !== defaultCols) nextParams.set('cols', String(cols));
      const qs = nextParams.toString();
      history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
    };

    const applyGalleryCols = value => {
      const snapped = snapCols(value) ?? defaultCols;
      gallery.style.setProperty('--cols', String(snapped));
      gallery.dataset.cols = String(snapped);
      const compact = isMobileCols() ? snapped >= 3 : snapped >= 9;
      gallery.style.setProperty('--gap', compact ? '6px' : snapped >= 6 || (isMobileCols() && snapped === 2) ? '10px' : '16px');
      gallery.classList.toggle('is-compact', compact);
    };

    const renderTags = () => {
      tagList.innerHTML = allTags
        .map(t => `<button type="button" class="tag-btn ${activeTag === t ? 'is-active' : ''}" data-tag="${t}">${t}</button>`)
        .join('');
    };

    const getAvailableCountries = () => {
      const pool = activeTag
        ? allItems.filter(item => item.tags.includes(activeTag))
        : allItems;
      const set = new Set();
      pool.forEach(item => (item.countries || []).forEach(c => set.add(c.toLowerCase())));
      return set;
    };

    const renderCountryState = () => {
      const available = getAvailableCountries();
      if (activeCountry && !available.has(activeCountry)) {
        activeCountry = null;
        syncUrl();
      }
      countryLabel.textContent = activeCountry || 'countries';
      countryToggle.classList.toggle('is-active', Boolean(activeCountry));
      countryMenu?.querySelectorAll('.country-option').forEach(opt => {
        const c = (opt.dataset.country || '').toLowerCase();
        opt.hidden = !available.has(c);
        opt.classList.toggle('is-active', c === activeCountry);
      });
      if (countryDropdown) {
        countryDropdown.hidden = available.size === 0;
      }
    };

    const renderGallery = () => {
      const hasFilter = Boolean(activeTag || activeCountry);
      manifestoBlock?.classList.toggle('is-hidden', hasFilter);

      const filtered = allItems.filter(item => {
        if (activeTag && !item.tags.includes(activeTag)) return false;
        if (activeCountry && !item.countries.includes(activeCountry)) return false;
        return true;
      });

      const tileHtml = item => `
        <figure class="tile" data-key="${item.project.slug}-${item.frame}">
          <div class="tile-frame"
            style="--ratio: 4 / 3"
            data-speed="${item.speed}"
            data-slug="${item.project.slug}"
            data-title="${item.project.title}"
            data-frame="${item.frame}"
            data-tags="${item.tags.join(' · ')}"
            data-countries="${item.countries.join(', ')}">
            <img class="is-lazy" data-src="${item.src}" alt="${item.project.title} #${item.frame}" decoding="async">
          </div>
          <figcaption class="tile-meta">
            <a href="project.html?p=${item.project.slug}">${item.project.title}</a>
            <div class="tile-tags">${item.tags.map(t => `<a class="tile-tag${activeTag === t ? ' is-active' : ''}" href="?tag=${encodeURIComponent(t)}" data-tile-tag="${t}">${t}</a>`).join('')}</div>
          </figcaption>
        </figure>
      `;

      const existingSentinel = document.getElementById('gallery-sentinel');
      if (existingSentinel) existingSentinel.remove();

      if (!filtered.length) {
        gallery.innerHTML = '<p>no photos match this filter.</p>';
        return;
      }

      const projectsCardHtml = `
        <figure class="tile tile-card-wrap" data-key="projects-index-card">
          <div class="tile-card">
            <h3 class="tile-card-title">projects</h3>
            <ul class="tile-card-list">
              ${projects.map(p => `<li><a href="project.html?p=${p.slug}">${p.title}</a></li>`).join('')}
            </ul>
          </div>
        </figure>
      `;

      const tileHtmlList = filtered.map(tileHtml);
      if (tileHtmlList.length >= 7) {
        tileHtmlList.splice(7, 0, projectsCardHtml);
      } else {
        tileHtmlList.push(projectsCardHtml);
      }

      gallery.innerHTML = '';
      ensureColumns(gallery, cols);
      appendTiles(gallery, tileHtmlList, cols);
      observeImages(gallery);
      registerParallax(gallery);
      startParallaxLoop();
    };

    const scrollToResults = instant => {
      window.scrollTo({ top: 0, behavior: instant ? 'auto' : 'smooth' });
    };

    const closeCountryMenu = () => {
      countryDropdown?.classList.remove('is-open');
      countryToggle?.setAttribute('aria-expanded', 'false');
    };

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
      syncUrl();
      renderCountryState();
      renderGallery();
      scrollToResults(false);
    });

    document.addEventListener('click', e => {
      if (!e.target.closest('#country-dropdown')) closeCountryMenu();
    });

    const applyTagFilter = tag => {
      if (!tag) return;
      activeTag = activeTag === tag ? null : tag;
      syncUrl();
      renderTags();
      renderCountryState();
      renderGallery();
      scrollToResults(false);
    };

    tagList.addEventListener('click', e => {
      const btn = e.target.closest('[data-tag]');
      if (!btn) return;
      applyTagFilter(btn.dataset.tag);
    });

    gallery.addEventListener('click', e => {
      const tagLink = e.target.closest('[data-tile-tag]');
      if (!tagLink) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      applyTagFilter(tagLink.dataset.tileTag);
    });

    clearBtn.addEventListener('click', () => {
      activeTag = null;
      activeCountry = null;
      closeCountryMenu();
      syncUrl();
      renderTags();
      renderCountryState();
      renderGallery();
      scrollToResults(false);
    });

    const handleColsChange = () => {
      const nextCols = snapCols(colsRange.value) ?? defaultCols;
      const changed = nextCols !== cols;
      cols = nextCols;
      colsRange.value = String(cols);
      applyGalleryCols(cols);
      persistCols();
      syncUrl();
      if (changed) renderGallery();
    };

    colsRange.addEventListener('input', handleColsChange);
    colsRange.addEventListener('change', handleColsChange);

    syncSliderBounds();
    colsRange.value = String(cols);
    applyGalleryCols(cols);

    MOBILE_QUERY.addEventListener?.('change', () => {
      syncSliderBounds();
      cols = snapCols(colsRange.value) ?? (isMobileCols() ? 2 : 3);
      colsRange.value = String(cols);
      applyGalleryCols(cols);
      persistCols();
      syncUrl();
    });
    renderTags();
    renderCountryState();
    renderGallery();

    if (activeTag || activeCountry) {
      requestAnimationFrame(() => scrollToResults(true));
    }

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
        const country = countryLink.dataset.lbCountry;
        activeCountry = activeCountry === country ? null : country;
        closeCountryMenu();
        syncUrl();
        renderCountryState();
        renderGallery();
        scrollToResults(false);
      }
    }, true);
  }

  if (page === 'project') {
    const slug = params.get('p') || projects[0]?.slug;
    const idx = Math.max(0, projects.findIndex(p => p.slug === slug));
    const p = projects[idx];
    if (!p) return;

    const prevP = projects[(idx - 1 + projects.length) % projects.length];
    const nextP = projects[(idx + 1) % projects.length];

    document.title = `${p.title} — Karachinsky Photo`;
    document.getElementById('project-title').textContent = p.title;
    document.getElementById('project-desc').textContent = p.manifesto;
    document.getElementById('project-tags').innerHTML = (p.tags || [])
      .map(t => `<a class="tag-btn" href="index.html?tag=${encodeURIComponent(t)}">${t}</a>`)
      .join('');
    document.getElementById('project-pager').innerHTML =
      `<a href="project.html?p=${prevP.slug}">&larr; ${prevP.title}</a> · <a href="project.html?p=${nextP.slug}">${nextP.title} &rarr;</a>`;

    const hashFrame = (location.hash || '').replace(/^#/, '').trim();
    const rawTargetFrame = hashFrame || params.get('frame') || '';
    const targetFrameNum = Number(rawTargetFrame);
    const validTargetFrame = Number.isInteger(targetFrameNum) && targetFrameNum >= 1 && targetFrameNum <= p.count
      ? targetFrameNum
      : null;

    const frames = Array.from({ length: p.count }, (_, i) => i + 1);
    const projectGallery = document.getElementById('project-gallery');
    const projCols = window.matchMedia('(max-width: 768px)').matches ? 2 : 6;
    projectGallery.style.setProperty('--cols', String(projCols));
    const tileHtmlList = frames.map(n => {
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
            data-tags="${(p.tags || []).join(' · ')}"
            data-countries="${frameCountries.join(', ')}">
            <img class="is-lazy" data-src="${p.dir}/${n}.jpg" alt="${p.title} #${n}" decoding="async">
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
    scrollDebounce = requestAnimationFrame(() => {
      scrollDebounce = null;
      startParallaxLoop();
    });
  }, { passive: true });
  window.addEventListener('resize', startParallaxLoop, { passive: true });

  initLightbox();
})();
