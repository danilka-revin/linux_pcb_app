/* ============================================================
   PSBees — интерактив сайта: анимации, карусель, счётчики,
   живые ссылки на установщики из GitHub Releases
   ============================================================ */

(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- шапка: скролл и мобильное меню ---------------- */

  const nav = $('#nav');
  const burger = $('#navBurger');
  const navMobile = $('#navMobile');

  const onScroll = () => {
    nav?.classList.toggle('is-scrolled', window.scrollY > 12);
    $('#toTop')?.classList.toggle('is-visible', window.scrollY > 700);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  burger?.addEventListener('click', () => {
    const open = navMobile.classList.toggle('is-open');
    burger.classList.toggle('is-open', open);
    burger.setAttribute('aria-expanded', String(open));
  });
  $$('#navMobile a').forEach((a) => a.addEventListener('click', () => {
    navMobile.classList.remove('is-open');
    burger.classList.remove('is-open');
    burger.setAttribute('aria-expanded', 'false');
  }));

  $('#toTop')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  });

  /* ---------------- появление блоков при скролле ---------------- */

  const reveals = $$('.reveal');
  if (reducedMotion) {
    reveals.forEach((el) => el.classList.add('in'));
  } else {
    // лёгкий каскад внутри одной группы
    const group = new Map();
    reveals.forEach((el) => {
      const parent = el.parentElement;
      const n = group.get(parent) ?? 0;
      group.set(parent, n + 1);
      el.style.setProperty('--d', `${Math.min(n * 0.09, 0.55)}s`);
    });
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.14, rootMargin: '0px 0px -6% 0px' });
    reveals.forEach((el) => io.observe(el));
  }

  /* ---------------- счётчики цифр ---------------- */

  $$('[data-count]').forEach((el) => {
    const target = parseFloat(el.dataset.count || '0');
    const suffix = el.dataset.suffix || '';
    if (reducedMotion || !target) {
      el.textContent = target.toLocaleString('ru-RU') + suffix;
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      const dur = 1400;
      const t0 = performance.now();
      const tick = (t) => {
        const p = Math.min((t - t0) / dur, 1);
        const eased = 1 - Math.pow(1 - p, 3); // ease-out cubic
        el.textContent = Math.round(target * eased).toLocaleString('ru-RU') + suffix;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, { threshold: 0.5 });
    io.observe(el);
  });

  /* ---------------- бегущая строка: дубль для бесшовного цикла ---------------- */

  const marqueeTrack = $('#marqueeTrack');
  if (marqueeTrack) {
    marqueeTrack.innerHTML += marqueeTrack.innerHTML; // цикл -50% работает
    if (reducedMotion) marqueeTrack.style.animation = 'none';
  }

  /* ---------------- карусель скриншотов ---------------- */

  const viewport = $('#carViewport');
  const dotsBox = $('#carDots');
  if (viewport && dotsBox) {
    const items = $$('.carousel__item', viewport);

    items.forEach((_, i) => {
      const b = document.createElement('button');
      b.className = 'dot' + (i === 0 ? ' is-active' : '');
      b.type = 'button';
      b.setAttribute('aria-label', `Скриншот ${i + 1}`);
      b.addEventListener('click', () => {
        items[i].scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
      });
      dotsBox.appendChild(b);
    });

    const dots = $$('.dot', dotsBox);
    const nearestIndex = () => {
      const center = viewport.scrollLeft + viewport.clientWidth / 2;
      let best = 0;
      let bestDist = Infinity;
      items.forEach((it, i) => {
        const c = it.offsetLeft + it.offsetWidth / 2;
        const d = Math.abs(c - center);
        if (d < bestDist) { bestDist = d; best = i; }
      });
      return best;
    };
    viewport.addEventListener('scroll', () => {
      const i = nearestIndex();
      dots.forEach((d, j) => d.classList.toggle('is-active', j === i));
    }, { passive: true });

    const step = (dir) => {
      const i = nearestIndex() + dir;
      const target = items[Math.max(0, Math.min(items.length - 1, i))];
      target?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
    };
    $('#carPrev')?.addEventListener('click', () => step(-1));
    $('#carNext')?.addEventListener('click', () => step(1));
  }

  /* ---------------- подсветка карточек под курсором ---------------- */

  $$('.card').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  });

  /* ---------------- 3D-наклон hero-скриншота ---------------- */

  const tilt = $('.tilt');
  if (tilt && !reducedMotion && matchMedia('(pointer: fine)').matches) {
    const visual = tilt.closest('.hero__visual');
    visual.addEventListener('pointermove', (e) => {
      const r = visual.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      tilt.style.transform = `rotateY(${x * 7}deg) rotateX(${-y * 6}deg)`;
    });
    visual.addEventListener('pointerleave', () => {
      tilt.style.transform = '';
    });
  }

  /* ---------------- FAQ: плавное раскрытие ---------------- */

  // details/summary работает и без JS; добавляем только эффект появления ответа
  $$('.faq__item').forEach((d) => {
    const answer = $('.faq__a', d) || $('p', d);
    if (!answer || reducedMotion) return;
    d.addEventListener('toggle', () => {
      if (!d.open) return;
      answer.animate(
        [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }],
        { duration: 260, easing: 'ease-out' },
      );
    });
  });

  /* ---------------- живые версии и ссылки на установщики ---------------- */

  const REPO = 'danilka-revin/linux_pcb_app';
  const winVersion = $('#winVersion');
  const liveNote = $('#liveNote');

  const applyRelease = (rel) => {
    const version = (rel.tag_name || '').replace(/^v/, '') || '—';
    if (winVersion) winVersion.textContent = version;

    const assets = rel.assets || [];
    const find = (kind) => assets.find((a) => {
      const n = (a.name || '').toLowerCase();
      if (kind === 'apk') return n.endsWith('.apk');
      return n.endsWith('.exe') && (kind === 'setup' ? n.includes('setup') : n.includes('portable'));
    });
    const setup = find('setup');
    const portable = find('portable');
    const apk = find('apk');

    const map = [
      ['#heroDownload', setup || portable],
      ['#dlSetup', setup],
      ['#dlPortable', portable],
      ['#dlApk', apk],
    ];
    map.forEach(([sel, asset]) => {
      const el = $(sel);
      if (!el) return;
      if (asset) {
        el.href = asset.browser_download_url;
        el.setAttribute('download', asset.name);
      } else if (sel !== '#dlApk') {
        el.href = `https://github.com/${REPO}/releases/tag/${rel.tag_name || 'latest'}`;
      }
      // #dlApk без ассета в релизе оставляем на прямую ссылку в репозиторий
    });

    if (liveNote) {
      liveNote.innerHTML = setup
        ? `Установщик <b>${setup.name}</b> доступен на странице релиза · <a href="https://github.com/${REPO}/releases">все версии</a>`
        : `Сборка установщика для Windows готовится CI — следите за <a href="https://github.com/${REPO}/releases">страницей релизов</a> (уже доступна версия ${version})`;
    }
  };

  (async () => {
    try {
      const cached = sessionStorage.getItem('psbees.release');
      if (cached) { applyRelease(JSON.parse(cached)); return; }
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rel = await res.json();
      sessionStorage.setItem('psbees.release', JSON.stringify(rel));
      applyRelease(rel);
    } catch {
      if (winVersion) winVersion.textContent = 'последняя';
      if (liveNote) {
        liveNote.innerHTML = `Не удалось получить данные релиза — установщики всегда на <a href="https://github.com/${REPO}/releases">странице релизов</a>`;
      }
    }
  })();

  /* ---------------- год в подвале ---------------- */

  const year = $('#year');
  if (year) year.textContent = new Date().getFullYear();

  /* ---------------- hero: анимированная печатная плата ---------------- */

  const canvas = $('#pcbCanvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  // трассы платы: список точек в относительных координатах (0..1)
  const traces = [
    [[0.05, 0.22], [0.22, 0.22], [0.3, 0.34], [0.52, 0.34], [0.6, 0.2], [0.92, 0.2]],
    [[0.02, 0.55], [0.18, 0.55], [0.28, 0.44], [0.55, 0.44], [0.68, 0.6], [0.97, 0.6]],
    [[0.08, 0.82], [0.3, 0.82], [0.42, 0.66], [0.62, 0.66], [0.74, 0.82], [0.95, 0.82]],
    [[0.12, 0.1], [0.12, 0.38], [0.34, 0.58], [0.34, 0.9]],
    [[0.85, 0.08], [0.85, 0.36], [0.62, 0.56], [0.62, 0.92]],
    [[0.48, 0.06], [0.48, 0.18], [0.36, 0.3], [0.36, 0.42]],
  ];
  const vias = [[0.3, 0.34], [0.52, 0.34], [0.28, 0.44], [0.55, 0.44], [0.42, 0.66], [0.62, 0.66],
    [0.12, 0.38], [0.34, 0.58], [0.85, 0.36], [0.62, 0.56], [0.48, 0.18], [0.36, 0.3]];

  let W = 0, H = 0, dpr = 1;
  let running = true;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);

  const draw = (t) => {
    ctx.clearRect(0, 0, W, H);

    // сетка точек
    ctx.fillStyle = 'rgba(139, 92, 246, 0.10)';
    for (let x = 12; x < W; x += 34) {
      for (let y = 12; y < H; y += 34) {
        ctx.fillRect(x, y, 1.6, 1.6);
      }
    }

    traces.forEach((pts, ti) => {
      // линия трассы
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
      ctx.strokeStyle = ti % 2 ? 'rgba(77, 162, 255, 0.30)' : 'rgba(139, 92, 246, 0.30)';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // бегущий импульс по трассе
      if (!reducedMotion) {
        const speed = 0.00013 * (ti + 1.4);
        const phase = (t * speed + ti * 0.23) % 1;
        const total = pts.length - 1;
        const seg = Math.min(Math.floor(phase * total), total - 1);
        const f = phase * total - seg;
        const [x1, y1] = pts[seg];
        const [x2, y2] = pts[seg + 1];
        const px = (x1 + (x2 - x1) * f) * W;
        const py = (y1 + (y2 - y1) * f) * H;
        const glow = ctx.createRadialGradient(px, py, 0, px, py, 16);
        glow.addColorStop(0, 'rgba(255, 180, 40, 0.95)');
        glow.addColorStop(1, 'rgba(255, 180, 40, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffd27a';
        ctx.beginPath();
        ctx.arc(px, py, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // контактные площадки и переходные отверстия
    vias.forEach(([x, y]) => {
      const px = x * W, py = y * H;
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 180, 40, 0.5)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = '#0a0e1a';
      ctx.fill();
    });

    if (!reducedMotion && running) requestAnimationFrame(draw);
  };

  if (reducedMotion) {
    draw(0);
  } else {
    // пауза, когда hero не виден (draw перепланирует кадр только пока running)
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !running) {
        running = true;
        requestAnimationFrame(draw);
      } else if (!e.isIntersecting) {
        running = false;
      }
    }, { threshold: 0.02 });
    io.observe(canvas);
    requestAnimationFrame(draw);
  }
})();
