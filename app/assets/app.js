/* =========================================================
   동백정밀 생산·재고 KPI 대시보드 — app.js
   외부 라이브러리 없이 SVG 차트를 직접 그린다.
   데이터: window.DASHBOARD_DATA (data/dashboard-data.js)
   ========================================================= */
(function () {
  'use strict';

  const DATA = window.DASHBOARD_DATA;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const nf = new Intl.NumberFormat('ko-KR');
  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  const COLORS = {
    brand: '#2456e6',
    brandSoft: '#8aa5f2',
    gray: '#b9c3d6',
    red: '#e0444a',
    amber: '#e89a1c',
    teal: '#0f9d8f',
    indigo: '#5b5bd6',
    palette: ['#2456e6', '#0f9d8f', '#e89a1c', '#7c5cff', '#e0444a', '#3aa0d8', '#8a94a6'],
  };

  const state = {
    tab: 'production',
    period: 'all',
    line: 'all',
    grain: 'day',
    invType: 'all',
    invAbc: 'all',
    invQuery: '',
    sortKey: 'amount',
    sortDir: 'desc',
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  /* ---------------- 숫자·날짜 ---------------- */
  function fmtInt(v) {
    return v == null || Number.isNaN(v) ? '–' : nf.format(Math.round(v));
  }
  function fmtPct(v) {
    return v == null || Number.isNaN(v) ? '–' : v.toFixed(1);
  }
  function trimNum(n) {
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
  }
  function compact(v) {
    if (v == null || Number.isNaN(v)) return '–';
    const abs = Math.abs(v);
    if (abs >= 1e8) return trimNum(v / 1e8) + '억';
    if (abs >= 1e4) {
      const man = v / 1e4;
      return (Math.abs(man) >= 100 ? nf.format(Math.round(man)) : trimNum(man)) + '만';
    }
    return nf.format(Math.round(v));
  }
  function esc(v) {
    return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function parseDate(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function isoDate(dt) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  function md(s) {
    const dt = parseDate(s);
    return `${dt.getMonth() + 1}/${dt.getDate()}`;
  }
  function weekStart(s) {
    const dt = parseDate(s);
    dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
    return isoDate(dt);
  }
  function niceStep(v) {
    if (!v || v <= 0) return 1;
    const exp = Math.floor(Math.log10(v));
    const base = Math.pow(10, exp);
    const n = v / base;
    const steps = [1, 2, 2.5, 5, 10];
    for (const s of steps) if (n <= s) return s * base;
    return 10 * base;
  }
  function niceMax(v) {
    if (!v || v <= 0) return 1;
    const exp = Math.floor(Math.log10(v));
    const base = Math.pow(10, exp);
    const n = v / base;
    const steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    let step = 10;
    for (const s of steps) {
      if (n <= s) {
        step = s;
        break;
      }
    }
    return step * base;
  }
  function ratio(num, den) {
    return den ? (num / den) * 100 : null;
  }

  /* ---------------- 필터 ---------------- */
  function inPeriod(d) {
    return state.period === 'all' || d.startsWith(state.period);
  }
  function matchLine(line) {
    return state.line === 'all' || line === state.line;
  }
  function periodLabel() {
    if (state.period === 'all') return `${DATA.meta.periodStart} ~ ${DATA.meta.periodEnd}`;
    return `2026년 ${Number(state.period.slice(5))}월`;
  }
  function lineLabel() {
    return state.line === 'all' ? '전체 라인' : state.line;
  }

  /* ---------------- 집계 ---------------- */
  function aggProduction() {
    const rows = DATA.dailyLine.filter((r) => inPeriod(r.d) && matchLine(r.line));
    const t = { plan: 0, prod: 0, defect: 0, good: 0, work: 0, down: 0 };
    for (const r of rows) {
      t.plan += r.plan;
      t.prod += r.prod;
      t.defect += r.defect;
      t.good += r.good;
      t.work += r.work;
      t.down += r.down;
    }
    t.achievement = ratio(t.prod, t.plan);
    t.defectRate = ratio(t.defect, t.prod);
    return t;
  }

  function calcOee(rows) {
    let planMin = 0, runMin = 0, ps = 0, prod = 0, good = 0;
    for (const r of rows) {
      planMin += r.planMin;
      runMin += r.runMin;
      ps += r.ps;
      prod += r.prod;
      good += r.good;
    }
    const availability = ratio(runMin, planMin);
    const performance = ratio(ps, runMin * 60);
    const quality = ratio(good, prod);
    const oee =
      availability != null && performance != null && quality != null
        ? (availability * performance * quality) / 10000
        : null;
    return { availability, performance, quality, oee };
  }

  function oeeRows() {
    return DATA.machineDaily.filter((r) => inPeriod(r.d) && matchLine(r.line));
  }

  /* ---------------- 공통 SVG ---------------- */
  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }
  function chartSize(host) {
    const W = Math.max(300, host.clientWidth - 24);
    const H = Math.max(170, host.clientHeight - 18);
    return { W, H };
  }
  function emptyChart(host, text) {
    host.innerHTML = `<div class="chart-empty">${esc(text || '표시할 데이터가 없습니다')}</div>`;
  }
  function baseSvg(host, W, H) {
    host.innerHTML = '';
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid meet' });
    host.appendChild(svg);
    return svg;
  }
  function addGrid(svg, { l, t, pw, ph, max, steps, formatY, min }) {
    const lo = min || 0;
    for (let i = 0; i <= steps; i++) {
      const v = lo + ((max - lo) * i) / steps;
      const y = t + ph - ((v - lo) / (max - lo)) * ph;
      svg.appendChild(
        svgEl('line', { x1: l, x2: l + pw, y1: y, y2: y, class: 'grid-line' })
      );
      const label = svgEl('text', {
        x: l - 8,
        y: y + 3.5,
        'text-anchor': 'end',
        class: 'axis-label',
      });
      label.textContent = formatY(v);
      svg.appendChild(label);
    }
  }
  function showTip(html, cx, cy) {
    const tip = $('#chartTooltip');
    tip.innerHTML = html;
    tip.classList.add('is-on');
    const rect = tip.getBoundingClientRect();
    let x = cx + 14;
    let y = cy - rect.height - 12;
    if (x + rect.width > window.innerWidth - 8) x = cx - rect.width - 14;
    if (x < 8) x = 8;
    if (y < 8) y = cy + 18;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }
  function hideTip() {
    const tip = $('#chartTooltip');
    tip.classList.remove('is-on');
  }
  function tipRows(series, i, format) {
    return series
      .map((s) => {
        const v = s.values[i];
        if (v == null) return '';
        return `<div class="tt-row"><span><i class="sw" style="background:${s.color}"></i>${esc(s.name)}</span><b>${format(v)}</b></div>`;
      })
      .join('');
  }

  /* ---------------- 선 차트 ---------------- */
  function drawLineChart(host, cfg) {
    const { W, H } = chartSize(host);
    const svg = baseSvg(host, W, H);
    const n = cfg.labels.length;
    if (!n) return emptyChart(host, cfg.emptyText);

    const l = cfg.padLeft || 52;
    const r = 16;
    const t = 16;
    const b = 30;
    const pw = W - l - r;
    const ph = H - t - b;
    const all = cfg.series.reduce((acc, s) => acc.concat(s.values.filter((v) => v != null)), []);
    if (!all.length) return emptyChart(host, cfg.emptyText);
    const max = cfg.max != null ? cfg.max : niceMax(Math.max.apply(null, all) * 1.08);
    const min = cfg.min != null ? cfg.min : 0;
    const span = max - min || 1;
    const x = (i) => (n === 1 ? l + pw / 2 : l + (i * pw) / (n - 1));
    const y = (v) => t + ph - ((v - min) / span) * ph;
    const formatY = cfg.yFormat || compact;

    addGrid(svg, { l, t, pw, ph, max, min, steps: 4, formatY });

    // X축 라벨
    const maxLabels = Math.max(3, Math.floor(pw / 54));
    const labelStep = Math.max(
      cfg.labelStep || 1,
      Math.max(1, Math.ceil(n / maxLabels))
    );
    for (let i = 0; i < n; i += labelStep) {
      const label = svgEl('text', {
        x: x(i),
        y: H - 10,
        'text-anchor': 'middle',
        class: 'axis-label',
      });
      label.textContent = cfg.labels[i];
      svg.appendChild(label);
    }
    if ((n - 1) % labelStep !== 0 && n > 1) {
      const label = svgEl('text', {
        x: x(n - 1),
        y: H - 10,
        'text-anchor': 'end',
        class: 'axis-label',
      });
      label.textContent = cfg.labels[n - 1];
      svg.appendChild(label);
    }

    const pathFor = (vals) => {
      let d = '';
      let pen = false;
      vals.forEach((v, i) => {
        if (v == null || Number.isNaN(v)) {
          pen = false;
          return;
        }
        d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        pen = true;
      });
      return d;
    };

    cfg.series.forEach((s) => {
      if (s.area && s.values.every((v) => v != null)) {
        const area = svgEl('path', {
          d: `${pathFor(s.values)}L${x(n - 1).toFixed(1)},${t + ph}L${x(0).toFixed(1)},${t + ph}Z`,
          fill: s.color,
          opacity: '0.09',
        });
        svg.appendChild(area);
      }
      svg.appendChild(
        svgEl('path', {
          d: pathFor(s.values),
          fill: 'none',
          stroke: s.color,
          'stroke-width': s.width || 2.2,
          'stroke-linejoin': 'round',
          'stroke-linecap': 'round',
          'stroke-dasharray': s.dashed ? '5 5' : 'none',
        })
      );
    });

    // 호버
    const hover = svgEl('g', { opacity: '0' });
    const vline = svgEl('line', {
      y1: t,
      y2: t + ph,
      stroke: '#9aa8c0',
      'stroke-width': 1,
      'stroke-dasharray': '4 4',
    });
    hover.appendChild(vline);
    const dots = cfg.series.map((s) =>
      svgEl('circle', { r: 3.6, fill: s.color, stroke: '#fff', 'stroke-width': 1.5 })
    );
    dots.forEach((d) => hover.appendChild(d));
    svg.appendChild(hover);

    const overlay = svgEl('rect', {
      x: l,
      y: t,
      width: pw,
      height: ph,
      fill: 'transparent',
      style: 'cursor:crosshair',
    });
    svg.appendChild(overlay);

    const move = (ev) => {
      const box = svg.getBoundingClientRect();
      const px = ((ev.clientX - box.left) / box.width) * W;
      let i = Math.round(((px - l) / (n === 1 ? 1 : pw / (n - 1))));
      i = Math.max(0, Math.min(n - 1, i));
      hover.setAttribute('opacity', '1');
      vline.setAttribute('x1', x(i));
      vline.setAttribute('x2', x(i));
      dots.forEach((dot, k) => {
        const v = cfg.series[k].values[i];
        if (v == null) {
          dot.setAttribute('opacity', '0');
          return;
        }
        dot.setAttribute('opacity', '1');
        dot.setAttribute('cx', x(i));
        dot.setAttribute('cy', y(v));
      });
      const title = cfg.titleFor ? cfg.titleFor(i) : cfg.labels[i];
      const valueFormat = cfg.valueFormat || ((v) => nf.format(Math.round(v)));
      showTip(
        `<div class="tt-title">${esc(title)}</div>${tipRows(cfg.series, i, valueFormat)}`,
        ev.clientX,
        ev.clientY
      );
    };
    overlay.addEventListener('pointermove', move);
    overlay.addEventListener('pointerleave', () => {
      hover.setAttribute('opacity', '0');
      hideTip();
    });
  }

  /* ---------------- 막대 차트 ---------------- */
  function drawBarChart(host, cfg) {
    const { W, H } = chartSize(host);
    const svg = baseSvg(host, W, H);
    const n = cfg.labels.length;
    if (!n) return emptyChart(host, cfg.emptyText);

    const l = 46;
    const r = 12;
    const t = 24;
    const b = 34;
    const pw = W - l - r;
    const ph = H - t - b;
    const max = cfg.max != null ? cfg.max : niceMax(Math.max.apply(null, cfg.values.concat([0])) * 1.25);
    const slot = pw / n;
    const barW = Math.min(46, slot * 0.52);
    const formatY = cfg.yFormat || ((v) => v.toFixed(1) + '%');

    addGrid(svg, { l, t, pw, ph, max, steps: 4, formatY });

    const baseY = t + ph;
    cfg.values.forEach((v, i) => {
      const val = Math.max(0, v || 0);
      const h = max ? (val / max) * ph : 0;
      const cx = l + slot * i + slot / 2;
      const color = typeof cfg.color === 'function' ? cfg.color(i, val) : cfg.color || COLORS.brand;
      const rect = svgEl('rect', {
        x: cx - barW / 2,
        y: baseY - h,
        width: barW,
        height: Math.max(h, 0.5),
        rx: Math.min(6, barW / 2),
        fill: color,
        class: 'bar',
      });
      svg.appendChild(rect);

      if (h > 14) {
        const label = svgEl('text', {
          x: cx,
          y: baseY - h - 7,
          'text-anchor': 'middle',
          class: 'value-label',
        });
        label.textContent = cfg.valueFormat ? cfg.valueFormat(val) : fmtPct(val) + '%';
        svg.appendChild(label);
      }

      const xlabel = svgEl('text', {
        x: cx,
        y: H - 12,
        'text-anchor': 'middle',
        class: 'axis-label',
      });
      xlabel.textContent = cfg.labels[i];
      svg.appendChild(xlabel);

      const hit = svgEl('rect', {
        x: l + slot * i,
        y: t,
        width: slot,
        height: ph,
        fill: 'transparent',
      });
      const show = (ev) => {
        const title = cfg.titleFor ? cfg.titleFor(i) : cfg.labels[i];
        const rows = `<div class="tt-row"><span>${esc(cfg.seriesName || '값')}</span><b>${esc(
          cfg.tipFormat ? cfg.tipFormat(val) : fmtPct(val) + '%'
        )}</b></div>`;
        showTip(`<div class="tt-title">${esc(title)}</div>${rows}`, ev.clientX, ev.clientY);
      };
      hit.addEventListener('pointermove', show);
      hit.addEventListener('pointerleave', hideTip);
      svg.appendChild(hit);
    });
  }

  /* ---------------- 파레토 차트 ---------------- */
  function drawPareto(host, cfg) {
    const { W, H } = chartSize(host);
    const svg = baseSvg(host, W, H);
    const n = cfg.labels.length;
    if (!n) return emptyChart(host, cfg.emptyText);

    const l = 48;
    const r = 44;
    const t = 22;
    const b = 34;
    const pw = W - l - r;
    const ph = H - t - b;
    const total = cfg.values.reduce((a, b2) => a + b2, 0);
    const max = niceMax(Math.max.apply(null, cfg.values.concat([1])) * 1.1);
    const slot = pw / n;
    const barW = Math.min(54, slot * 0.5);
    const baseY = t + ph;
    const x = (i) => l + slot * i + slot / 2;
    const y = (v) => baseY - (v / max) * ph;
    const y2 = (p) => baseY - (p / 100) * ph;

    // 좌축
    for (let i = 0; i <= 4; i++) {
      const v = (max * i) / 4;
      const yy = y(v);
      svg.appendChild(svgEl('line', { x1: l, x2: l + pw, y1: yy, y2: yy, class: 'grid-line' }));
      const label = svgEl('text', { x: l - 8, y: yy + 3.5, 'text-anchor': 'end', class: 'axis-label' });
      label.textContent = compact(v);
      svg.appendChild(label);
    }
    // 우축
    for (let i = 0; i <= 4; i++) {
      const p = i * 25;
      const label = svgEl('text', {
        x: l + pw + 8,
        y: y2(p) + 3.5,
        'text-anchor': 'start',
        class: 'axis-label',
      });
      label.textContent = `${p}%`;
      svg.appendChild(label);
    }

    let cum = 0;
    const points = [];
    cfg.values.forEach((v, i) => {
      cum += v;
      const share = total ? (cum / total) * 100 : 0;
      points.push([x(i), y2(share)]);

      const h = (v / max) * ph;
      const rect = svgEl('rect', {
        x: x(i) - barW / 2,
        y: baseY - h,
        width: barW,
        height: Math.max(h, 0.5),
        rx: 5,
        fill: COLORS.brand,
        class: 'bar',
      });
      svg.appendChild(rect);

      const xlabel = svgEl('text', {
        x: x(i),
        y: H - 12,
        'text-anchor': 'middle',
        class: 'axis-label',
      });
      xlabel.textContent = cfg.labels[i];
      svg.appendChild(xlabel);

      const hit = svgEl('rect', {
        x: l + slot * i,
        y: t,
        width: slot,
        height: ph,
        fill: 'transparent',
      });
      const show = (ev) => {
        showTip(
          `<div class="tt-title">${esc(cfg.labels[i])}</div>
           <div class="tt-row"><span>정지시간</span><b>${nf.format(v)}분</b></div>
           <div class="tt-row"><span>비중</span><b>${fmtPct((v / total) * 100)}%</b></div>
           <div class="tt-row"><span>누적</span><b>${fmtPct(share)}%</b></div>`,
          ev.clientX,
          ev.clientY
        );
      };
      hit.addEventListener('pointermove', show);
      hit.addEventListener('pointerleave', hideTip);
      svg.appendChild(hit);
    });

    svg.appendChild(
      svgEl('path', {
        d: points.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(''),
        fill: 'none',
        stroke: COLORS.amber,
        'stroke-width': 2.2,
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
        style: 'pointer-events:none',
      })
    );
    points.forEach((p) => {
      svg.appendChild(
        svgEl('circle', {
          cx: p[0],
          cy: p[1],
          r: 3.4,
          fill: '#fff',
          stroke: COLORS.amber,
          'stroke-width': 2,
          style: 'pointer-events:none',
        })
      );
    });
  }

  /* ---------------- 도넛 ---------------- */
  function drawDonut(host, legendHost, items, centerTop, centerBottom) {
    const total = items.reduce((a, b) => a + b.value, 0);
    if (!total) {
      host.innerHTML = '<div class="chart-empty">데이터 없음</div>';
      legendHost.innerHTML = '';
      return;
    }
    const size = 164;
    const cx = 82;
    const cy = 82;
    const r = 60;
    const sw = 18;
    const C = 2 * Math.PI * r;
    const svg = svgEl('svg', { viewBox: `0 0 ${size} ${size}` });
    svg.appendChild(
      svgEl('circle', { cx, cy, r, fill: 'none', stroke: '#eef1f7', 'stroke-width': sw })
    );
    let offset = 0;
    items.forEach((it) => {
      const len = (it.value / total) * C;
      const seg = svgEl('circle', {
        cx,
        cy,
        r,
        fill: 'none',
        stroke: it.color,
        'stroke-width': sw,
        'stroke-dasharray': `${Math.max(len - 2.5, 0)} ${C - Math.max(len - 2.5, 0)}`,
        'stroke-dashoffset': -offset,
        transform: `rotate(-90 ${cx} ${cy})`,
      });
      const title = svgEl('title');
      title.textContent = `${it.name} ${fmtPct((it.value / total) * 100)}%`;
      seg.appendChild(title);
      svg.appendChild(seg);
      offset += len;
    });

    const t1 = svgEl('text', { x: cx, y: cy - 2, 'text-anchor': 'middle', class: 'donut-center big' });
    t1.textContent = centerTop;
    svg.appendChild(t1);
    const t2 = svgEl('text', { x: cx, y: cy + 15, 'text-anchor': 'middle', class: 'donut-center small' });
    t2.textContent = centerBottom;
    svg.appendChild(t2);

    host.innerHTML = '';
    host.appendChild(svg);

    legendHost.innerHTML = items
      .map((it) => {
        const share = fmtPct((it.value / total) * 100);
        return `<li>
          <span class="sw" style="background:${it.color}"></span>
          <span class="name" title="${esc(it.name)}">${esc(it.name)}</span>
          <span class="val"><b>${esc(it.display)}</b> · ${share}%</span>
        </li>`;
      })
      .join('');
  }

  /* ---------------- 가로 막대 ---------------- */
  function drawHBars(host, items, opts) {
    const o = opts || {};
    if (!items.length) {
      host.innerHTML = '<p class="chart-empty">표시할 데이터가 없습니다</p>';
      return;
    }
    const max = o.max != null ? o.max : Math.max.apply(null, items.map((x) => x.value).concat([1]));
    host.innerHTML = items
      .map((it) => {
        const w = Math.max(1.5, (it.value / max) * 100);
        return `<div class="hbar-row" title="${esc(it.title || `${it.label} ${it.display}`)}">
          <div class="hbar-label">
            <strong>${esc(it.label)}</strong>
            ${it.sub ? `<small>${esc(it.sub)}</small>` : ''}
          </div>
          <div class="hbar-track"><div class="hbar-fill" style="width:${w}%;background:${it.color || COLORS.brand}"></div></div>
          <div class="hbar-value">${esc(it.display)}${it.valueSub ? `<small>${esc(it.valueSub)}</small>` : ''}</div>
        </div>`;
      })
      .join('');
  }

  /* ---------------- 생산 탭 ---------------- */
  function renderProdKpis() {
    const p = aggProduction();
    const o = calcOee(oeeRows());

    setText('kpiProduced', fmtInt(p.prod));
    setText('kpiProducedSub', `계획 ${fmtInt(p.plan)}개 · ${p.plan >= p.prod ? '부족' : '초과'} ${fmtInt(Math.abs(p.plan - p.prod))}개`);
    setText('kpiAchievement', fmtPct(p.achievement));
    setText('kpiAchievementSub', `생산 ${fmtInt(p.prod)} ÷ 계획 ${fmtInt(p.plan)}`);
    setText('kpiDefectRate', fmtPct(p.defectRate));
    setText('kpiDefectSub', `불량 ${fmtInt(p.defect)}개 ÷ 생산 ${fmtInt(p.prod)}개`);
    setText('kpiOee', fmtPct(o.oee));
    setText(
      'kpiOeeSub',
      `가동 ${fmtPct(o.availability)} × 성능 ${fmtPct(o.performance)} × 양품 ${fmtPct(o.quality)}`
    );

    const bar = (id, value, scale) => {
      const el = document.getElementById(id);
      if (el) el.style.width = `${Math.max(0, Math.min(100, value == null ? 0 : (value / scale) * 100))}%`;
    };
    bar('kpiProducedBar', p.achievement, 100);
    bar('kpiAchievementBar', p.achievement, 100);
    bar('kpiDefectBar', p.defectRate, 3);
    bar('kpiOeeBar', o.oee, 100);
  }

  function trendRows() {
    const map = new Map();
    DATA.dailyLine
      .filter((r) => inPeriod(r.d) && matchLine(r.line))
      .forEach((r) => {
        const key = state.grain === 'week' ? weekStart(r.d) : r.d;
        if (!map.has(key)) map.set(key, { d: key, plan: 0, prod: 0, defect: 0 });
        const row = map.get(key);
        row.plan += r.plan;
        row.prod += r.prod;
        row.defect += r.defect;
      });
    return Array.from(map.values()).sort((a, b) => (a.d < b.d ? -1 : 1));
  }

  function renderProdTrend() {
    const rows = trendRows();
    const host = $('#chartProduction');
    const vals = rows.reduce((acc, r) => acc.concat([r.plan, r.prod]), []);
    const lo = vals.length ? Math.min.apply(null, vals) : 0;
    const hi = vals.length ? Math.max.apply(null, vals) : 1;
    const step = niceStep(Math.max(hi - lo, 1) / 3);
    let axisMin = Math.max(0, Math.floor(lo / step) * step - step);
    let axisMax = axisMin + step * 4;
    while (axisMax < hi) {
      axisMin += step;
      axisMax += step;
    }

    setText(
      'prodTrendSub',
      `${state.grain === 'day' ? '일별' : '주별(월요일 시작)'} 생산수량과 계획수량 · ${periodLabel()} · ${lineLabel()} · 세로축 ${nf.format(axisMin)}개부터`
    );
    $('#prodTrendLegend').innerHTML = `
      <span class="legend-item"><i style="background:${COLORS.gray}"></i>계획</span>
      <span class="legend-item"><i style="background:${COLORS.brand}"></i>생산</span>`;
    drawLineChart(host, {
      labels: rows.map((r) => md(r.d)),
      titleFor: (i) =>
        state.grain === 'day'
          ? `${rows[i].d} (${WEEKDAYS[parseDate(rows[i].d).getDay()]})`
          : `${rows[i].d} 주`,
      series: [
        { name: '계획', values: rows.map((r) => r.plan), color: COLORS.gray, dashed: true, width: 2 },
        { name: '생산', values: rows.map((r) => r.prod), color: COLORS.brand, area: true, width: 2.4 },
      ],
      min: axisMin,
      max: axisMax,
      yFormat: (v) => nf.format(Math.round(v)),
      valueFormat: (v) => `${nf.format(Math.round(v))}개`,
      labelStep: Math.max(1, Math.ceil(rows.length / 9)),
    });
  }

  function renderLineDefect() {
    const rows = DATA.orders.lines.map((line) => {
      const t = DATA.dailyLine
        .filter((r) => inPeriod(r.d) && r.line === line)
        .reduce((a, r) => ({ prod: a.prod + r.prod, defect: a.defect + r.defect }), { prod: 0, defect: 0 });
      return { line, rate: ratio(t.defect, t.prod), prod: t.prod, defect: t.defect };
    });
    const maxRate = Math.max.apply(null, rows.map((r) => r.rate || 0).concat([0.1]));
    drawBarChart($('#chartLineDefect'), {
      labels: rows.map((r) => r.line.replace('라인', '')),
      values: rows.map((r) => r.rate || 0),
      max: niceMax(maxRate * 1.15),
      seriesName: '불량률',
      titleFor: (i) => `${rows[i].line} · 불량 ${fmtInt(rows[i].defect)} / 생산 ${fmtInt(rows[i].prod)}`,
      color: (i, v) => {
        if (state.line !== 'all') return rows[i].line === state.line ? COLORS.brand : '#ccd5e6';
        return v === maxRate ? COLORS.red : '#6f8fe8';
      },
      valueFormat: (v) => `${fmtPct(v)}%`,
      tipFormat: (v) => `${fmtPct(v)}%`,
    });
  }

  function renderStops() {
    const map = new Map();
    DATA.stops
      .filter((r) => inPeriod(r.d) && matchLine(r.line))
      .forEach((r) => map.set(r.reason, (map.get(r.reason) || 0) + r.min));
    const items = Array.from(map.entries())
      .map(([reason, min]) => ({ reason, min }))
      .sort((a, b) => b.min - a.min);
    drawPareto($('#chartStops'), {
      labels: items.map((x) => x.reason),
      values: items.map((x) => x.min),
      emptyText: '해당 조건의 정지 기록이 없습니다',
    });
  }

  function renderMachineOee() {
    const map = new Map();
    oeeRows().forEach((r) => {
      if (!map.has(r.m)) {
        map.set(r.m, { m: r.m, line: r.line, planMin: 0, runMin: 0, ps: 0, prod: 0, good: 0 });
      }
      const t = map.get(r.m);
      t.planMin += r.planMin;
      t.runMin += r.runMin;
      t.ps += r.ps;
      t.prod += r.prod;
      t.good += r.good;
    });
    const items = Array.from(map.values())
      .map((t) => {
        const o = calcOee([{ planMin: t.planMin, runMin: t.runMin, ps: t.ps, prod: t.prod, good: t.good }]);
        return { ...t, oee: o.oee, availability: o.availability };
      })
      .sort((a, b) => (b.oee || 0) - (a.oee || 0));

    drawHBars(
      $('#chartMachineOee'),
      items.map((it) => ({
        label: it.m,
        sub: it.line,
        value: it.oee || 0,
        display: `${fmtPct(it.oee)}%`,
        valueSub: `가동 ${fmtPct(it.availability)}%`,
        color: it.oee >= 85 ? COLORS.teal : it.oee >= 75 ? COLORS.brand : COLORS.red,
        title: `${it.m} · ${it.line} · OEE ${fmtPct(it.oee)}% (가동 ${fmtPct(it.availability)}%)`,
      }))
    );
  }

  function renderDefectDonut() {
    const map = new Map();
    DATA.defects
      .filter((r) => inPeriod(r.d) && matchLine(r.line))
      .forEach((r) => map.set(r.type, (map.get(r.type) || 0) + r.qty));
    const items = Array.from(map.entries())
      .map(([type, qty], i) => ({ name: type, value: qty, display: `${fmtInt(qty)}개`, color: COLORS.palette[i % COLORS.palette.length] }))
      .sort((a, b) => b.value - a.value);
    const total = items.reduce((a, b) => a + b.value, 0);
    setText('defectDonutSub', `불량수량 기준 · ${periodLabel()} · ${lineLabel()}`);
    drawDonut($('#chartDefectDonut'), $('#defectLegend'), items, fmtInt(total), '총 불량(개)');
  }

  function renderParts() {
    const map = new Map();
    DATA.parts
      .filter((r) => inPeriod(r.d) && matchLine(r.line))
      .forEach((r) => {
        if (!map.has(r.part)) map.set(r.part, { part: r.part, name: r.name, prod: 0, defect: 0 });
        const t = map.get(r.part);
        t.prod += r.prod;
        t.defect += r.defect;
      });
    const items = Array.from(map.values()).sort((a, b) => b.prod - a.prod);
    const max = Math.max.apply(null, items.map((x) => x.prod).concat([1]));
    drawHBars(
      $('#chartParts'),
      items.map((it) => ({
        label: it.part,
        sub: it.name,
        value: it.prod,
        display: compact(it.prod),
        valueSub: `불량 ${fmtPct(ratio(it.defect, it.prod))}%`,
        color: COLORS.brand,
        title: `${it.part} ${it.name} · 생산 ${nf.format(it.prod)}개 · 불량률 ${fmtPct(ratio(it.defect, it.prod))}%`,
      })),
      { max }
    );
  }

  function renderProduction() {
    hideTip();
    renderProdKpis();
    renderProdTrend();
    renderLineDefect();
    renderStops();
    renderMachineOee();
    renderDefectDonut();
    renderParts();
  }

  /* ---------------- 재고 탭 ---------------- */
  function renderInventory() {
    hideTip();
    const inv = DATA.inventory;
    const t = inv.totals;
    const abcA = t.byAbc.find((x) => x.abc === 'A');
    const finished = inv.items.filter((x) => x.type === '완제품');
    const finishedAmount = finished.reduce((a, x) => a + x.amount, 0);

    setText('invAmount', nf.format(t.amount));
    setText('invAmountSub', `기말재고 × 단가 · ${t.count}품목`);
    setText('invBelow', nf.format(t.belowCount));
    setText('invBelowSub', `기말재고 < 안전재고 · 부족액 ${compact(t.belowAmount)}원`);
    setText('invAbcShare', fmtPct(ratio(abcA ? abcA.amount : 0, t.amount)));
    setText('invAbcSub', `A등급 ${abcA ? abcA.count : 0}품목 · 재고금액 누적 80% 기준`);
    setText('invFinished', nf.format(finishedAmount));
    setText('invFinishedSub', `완제품 ${finished.length}품목 합계`);

    const typeColors = { 원자재: COLORS.brand, 재공: COLORS.teal, 완제품: COLORS.indigo };
    drawHBars(
      $('#chartInvType'),
      t.byType.map((x) => ({
        label: x.type,
        value: x.amount,
        display: `${compact(x.amount)}원`,
        color: typeColors[x.type] || COLORS.gray,
        title: `${x.type} ${nf.format(x.amount)}원 (${fmtPct(ratio(x.amount, t.amount))}%)`,
      })),
      { max: Math.max.apply(null, t.byType.map((x) => x.amount).concat([1])) }
    );

    const abcColors = { A: COLORS.brand, B: COLORS.amber, C: COLORS.gray };
    drawDonut(
      $('#chartAbc'),
      $('#abcLegend'),
      t.byAbc.map((x) => ({
        name: `${x.abc}등급 (${x.count}품목)`,
        value: x.amount,
        display: `${compact(x.amount)}원`,
        color: abcColors[x.abc],
      })),
      compact(t.amount),
      '총 재고금액(원)'
    );

    renderBelowTable();
    renderInvTable();
  }

  function renderBelowTable() {
    const rows = DATA.inventory.items.filter((x) => x.gap < 0).sort((a, b) => a.gap - b.gap);
    const tbody = $('#belowTable tbody');
    setText('belowBadge', `${rows.length}건`);
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="muted">안전재고 미달 품목이 없습니다.</td></tr>';
      return;
    }
    tbody.innerHTML = rows
      .map(
        (x) => `<tr>
          <td><span class="code">${esc(x.code)}</span></td>
          <td class="name">${esc(x.name)}</td>
          <td><span class="pill pill-type">${esc(x.type)}</span></td>
          <td class="num">${nf.format(x.end)}</td>
          <td class="num">${nf.format(x.safety)}</td>
          <td class="num neg">${nf.format(x.gap)}</td>
          <td class="num neg">${fmtPct(x.ratio)}%</td>
          <td>${esc(x.unit)}</td>
        </tr>`
      )
      .join('');
  }

  function renderInvTable() {
    const q = state.invQuery.trim().toLowerCase();
    let rows = DATA.inventory.items.filter((x) => {
      if (state.invType !== 'all' && x.type !== state.invType) return false;
      if (state.invAbc !== 'all' && x.abc !== state.invAbc) return false;
      if (q) {
        const hay = `${x.code} ${x.name} ${x.type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    rows = rows.slice().sort((a, b) => {
      const k = state.sortKey;
      const av = a[k];
      const bv = b[k];
      let cmp;
      if (typeof av === 'string') cmp = av.localeCompare(bv, 'ko');
      else cmp = (av || 0) - (bv || 0);
      return state.sortDir === 'asc' ? cmp : -cmp;
    });

    const tbody = $('#invTable tbody');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="12" class="muted">조건에 맞는 품목이 없습니다.</td></tr>';
    } else {
      tbody.innerHTML = rows
        .map(
          (x) => `<tr>
            <td><span class="code">${esc(x.code)}</span></td>
            <td class="name">${esc(x.name)}</td>
            <td><span class="pill pill-type">${esc(x.type)}</span></td>
            <td><span class="pill pill-${x.abc.toLowerCase()}">${esc(x.abc)}</span></td>
            <td class="num">${nf.format(x.begin)}</td>
            <td class="num">${nf.format(x.in)}</td>
            <td class="num">${nf.format(x.out)}</td>
            <td class="num">${nf.format(x.end)}</td>
            <td class="num">${nf.format(x.safety)}</td>
            <td class="num">${nf.format(x.price)}</td>
            <td class="num"><strong>${nf.format(x.amount)}</strong></td>
            <td><span class="pill ${x.status === '미달' ? 'pill-danger' : 'pill-ok'}">${esc(x.status)}</span></td>
          </tr>`
        )
        .join('');
    }

    const sortLabel = { code: '품목코드', name: '품명', type: '구분', begin: '기초', in: '입고', out: '출고', end: '기말', safety: '안전', price: '단가', amount: '재고금액' }[state.sortKey] || '';
    setText('invTableNote', `${rows.length} / ${DATA.inventory.items.length}품목 표시 · ${sortLabel} ${state.sortDir === 'asc' ? '오름차순' : '내림차순'}`);

    $$('#invTable .th-sort').forEach((btn) => {
      const on = btn.dataset.sort === state.sortKey;
      btn.classList.toggle('is-sorted', on);
      const th = btn.closest('th');
      if (on) th.setAttribute('aria-sort', state.sortDir === 'asc' ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    });
  }

  /* ---------------- 출하 탭 ---------------- */
  function renderShipping() {
    hideTip();
    const s = DATA.shipments;
    const sum = (rows, key) => rows.reduce((a, r) => a + r[key], 0);
    const y2025 = sum(s.ytd, 'y2025');
    const y2026 = sum(s.ytd, 'y2026');
    const growth = ratio(y2026 - y2025, y2025);
    const recent = sum(s.weekly, 'qty');
    const top = s.ytd.slice().sort((a, b) => b.y2026 - a.y2026)[0];

    setText('shipYtd', nf.format(y2026));
    setText('shipYtdSub', `전년 동기 ${nf.format(y2025)}개`);
    setText('shipGrowth', growth == null ? '–' : `${growth >= 0 ? '+' : ''}${fmtPct(growth)}`);
    const growthEl = $('#shipGrowth');
    if (growthEl) growthEl.className = growth >= 0 ? 'up' : 'down';
    setText('shipGrowthSub', `2026 1~9월 ${nf.format(y2026)} ÷ 2025 ${nf.format(y2025)}`);
    setText('shipRecent', nf.format(recent));
    setText('shipRecentSub', `주평균 ${nf.format(Math.round(recent / (s.weekly.length || 1)))}개 · ${s.weekly.length}주`);
    setText('shipTopPart', top ? top.name : '–');
    setText('shipTopPartSub', top ? `2026 1~9월 ${nf.format(top.y2026)}개` : '–');

    renderShipMonthly();
    renderShipWeekly();
    renderShipParts();
    renderShipTable();
  }

  function renderShipMonthly() {
    const map = new Map(DATA.shipments.totals.map((r) => [r.m, r.qty]));
    const labels = Array.from({ length: 12 }, (_, i) => `${i + 1}월`);
    const series2025 = labels.map((_, i) => map.get(`2025-${String(i + 1).padStart(2, '0')}`) ?? null);
    const series2026 = labels.map((_, i) => map.get(`2026-${String(i + 1).padStart(2, '0')}`) ?? null);
    drawLineChart($('#chartShipMonth'), {
      labels,
      titleFor: (i) => `${i + 1}월`,
      series: [
        { name: '2025', values: series2025, color: COLORS.gray, dashed: true, width: 2 },
        { name: '2026', values: series2026, color: COLORS.brand, area: true, width: 2.4 },
      ],
      valueFormat: (v) => `${nf.format(Math.round(v))}개`,
      labelStep: 1,
    });
  }

  function renderShipWeekly() {
    const rows = DATA.shipments.weekly;
    drawLineChart($('#chartShipWeek'), {
      labels: rows.map((r) => md(r.w)),
      titleFor: (i) => `${rows[i].w} 주`,
      series: [{ name: '출하수량', values: rows.map((r) => r.qty), color: COLORS.teal, area: true, width: 2.4 }],
      valueFormat: (v) => `${nf.format(Math.round(v))}개`,
      labelStep: Math.max(1, Math.ceil(rows.length / 6)),
    });
  }

  function renderShipParts() {
    const items = DATA.shipments.ytd.slice().sort((a, b) => b.y2026 - a.y2026);
    const max = Math.max.apply(null, items.map((x) => x.y2026).concat([1]));
    drawHBars(
      $('#chartShipParts'),
      items.map((it) => ({
        label: it.name,
        sub: it.part,
        value: it.y2026,
        display: compact(it.y2026),
        color: COLORS.brand,
        title: `${it.part} ${it.name} · 2026 1~9월 ${nf.format(it.y2026)}개`,
      })),
      { max }
    );
  }

  function renderShipTable() {
    const tbody = $('#shipTable tbody');
    tbody.innerHTML = DATA.shipments.ytd
      .slice()
      .sort((a, b) => b.y2026 - a.y2026)
      .map((r) => {
        const diff = r.y2026 - r.y2025;
        const cls = diff > 0 ? 'pos' : diff < 0 ? 'neg' : 'muted';
        const growth = r.growth == null ? '–' : `${r.growth >= 0 ? '+' : ''}${fmtPct(r.growth)}%`;
        return `<tr>
          <td><span class="code">${esc(r.part)}</span></td>
          <td class="name">${esc(r.name)}</td>
          <td class="num">${nf.format(r.y2025)}</td>
          <td class="num">${nf.format(r.y2026)}</td>
          <td class="num ${cls}">${diff >= 0 ? '+' : ''}${nf.format(diff)}</td>
          <td class="num ${cls}">${growth}</td>
        </tr>`;
      })
      .join('');
  }

  /* ---------------- 탭·필터 이벤트 ---------------- */
  function activateTab(tab, updateHash) {
    if (!['production', 'inventory', 'shipping'].includes(tab)) tab = 'production';
    hideTip();
    state.tab = tab;
    if (updateHash !== false) {
      if (location.hash !== `#${tab}`) location.hash = tab;
    }
    $$('.tab').forEach((btn) => {
      const on = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    $$('.panel').forEach((panel) => {
      const on = panel.id === `panel-${tab}`;
      panel.hidden = !on;
      panel.classList.toggle('is-active', on);
    });
    requestAnimationFrame(() => {
      if (tab === 'production') renderProduction();
      else if (tab === 'inventory') renderInventory();
      else if (tab === 'shipping') renderShipping();
    });
  }

  function bindSegmented(id, key, render) {
    const group = document.getElementById(id);
    if (!group) return;
    group.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.seg');
      if (!btn) return;
      state[key] = btn.dataset[key];
      $$('.seg', group).forEach((b) => {
        const on = b === btn;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      render();
    });
  }

  function bindEvents() {
    $$('.tab').forEach((btn) => btn.addEventListener('click', () => activateTab(btn.dataset.tab)));

    bindSegmented('periodFilter', 'period', renderProduction);
    bindSegmented('lineFilter', 'line', renderProduction);
    bindSegmented('grainFilter', 'grain', renderProduction);

    $('#invSearch').addEventListener('input', (ev) => {
      state.invQuery = ev.target.value;
      renderInvTable();
    });
    $('#invType').addEventListener('change', (ev) => {
      state.invType = ev.target.value;
      renderInvTable();
    });
    $('#invAbcFilter').addEventListener('change', (ev) => {
      state.invAbc = ev.target.value;
      renderInvTable();
    });
    $$('#invTable .th-sort').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.sort;
        if (state.sortKey === key) state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        else {
          state.sortKey = key;
          state.sortDir = key === 'code' || key === 'name' || key === 'type' ? 'asc' : 'desc';
        }
        renderInvTable();
      });
    });

    $('#printBtn').addEventListener('click', () => window.print());
    window.addEventListener('scroll', hideTip, { passive: true });

    window.addEventListener('hashchange', () => {
      const t = (location.hash || '').replace('#', '');
      if (['production', 'inventory', 'shipping'].includes(t) && t !== state.tab) {
        activateTab(t, false);
      }
    });

    let timer;
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (state.tab === 'production') renderProduction();
        else if (state.tab === 'inventory') renderInventory();
        else if (state.tab === 'shipping') renderShipping();
      }, 180);
    });
  }

  /* ---------------- 초기화 ---------------- */
  function initMeta() {
    const meta = DATA.meta;
    setText('periodBadge', `기준 ${meta.periodStart} ~ ${meta.periodEnd.slice(5)}`);
    setText('updatedAt', `기준일 ${meta.periodEnd} · 갱신 ${meta.generatedAt}`);
    setText('footerSources', `출처: ${meta.sources.join(' · ')}`);
  }

  function fail() {
    const main = $('#main');
    main.innerHTML = `
      <div class="card" style="padding:28px;max-width:720px;margin:40px auto;">
        <h2 style="font-size:18px;margin-bottom:8px;">데이터 파일을 찾지 못했습니다</h2>
        <p style="color:#6b7890;font-size:13.5px;line-height:1.7;">
          <code>app/data/dashboard-data.js</code> 가 없거나 읽히지 않았습니다.<br />
          프로젝트 루트에서 <code>python app/build_data.py</code> 를 실행해 데이터를 생성한 뒤 새로고침하세요.
        </p>
      </div>`;
    setText('updatedAt', '데이터 없음');
  }

  function init() {
    if (!DATA) {
      fail();
      return;
    }
    initMeta();
    bindEvents();
    const initial = (location.hash || '').replace('#', '');
    if (['production', 'inventory', 'shipping'].includes(initial)) {
      activateTab(initial, false);
    } else {
      renderProduction();
    }
    console.info(
      `[dashboard] ${DATA.meta.title} · ${DATA.meta.periodStart}~${DATA.meta.periodEnd} · rows: daily ${DATA.daily.length}, machineDaily ${DATA.machineDaily.length}`
    );
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
