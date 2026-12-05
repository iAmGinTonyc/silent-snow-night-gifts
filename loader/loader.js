// Загрузочный экран: сверху лента игрушек, посередине открытая коробка. Нажали на игрушку — она падает в коробку,
// коробка уезжает вправо, слева приезжает новая и раскрывается. Коробка и створки повторяют scripts/box_pack.gd
// (те же размеры в единицах игры, те же углы и картинки). Картинки в папку loader/ кладёт tools/build_web.sh.
// Страница (web/shell.html) зовёт: SSNGLoader.progress(сколько, всего), ready() и fail().
(function () {
	const root = document.getElementById('loader');
	if (!root) {
		return;
	}
	const query = new URLSearchParams(location.search);
	const lang = window.SSNG_LANG || (query.get('lang') === 'ru' ? 'ru' : 'en');
	const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
	const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const hold = query.get('loader') === 'hold';
	const MIN_SHOW_MS = 2500;   // если никто ничего не трогал, экран уходит сам, но не раньше этого
	const ART = 'loader/';

	const TEXT = {
		en: {
			hint: touch ? 'Tap a toy to pack it' : 'Click a toy to pack it',
			play: 'Open the shop',
			readyHint: 'The shop is ready. Pack some more or come in.',
			prev: 'Previous toys',
			next: 'More toys',
			rotate: ['Turn your device sideways', 'The shop only fits in landscape. The night waits for you: the game is paused.', 'Play in full screen'],
			lines: ['Warming up the shop...', 'Sharpening the scissors...', 'Counting snowflakes...',
				'Asking the cat to stay off the paper...', 'Folding the first corners...', 'Polishing the little bell...',
				'Wrapping up the loading...'],
		},
		ru: {
			hint: 'Нажми на игрушку, чтобы уложить её',
			play: 'Открыть лавку',
			readyHint: 'Лавка готова. Можно уложить ещё или заходить.',
			prev: 'Предыдущие игрушки',
			next: 'Ещё игрушки',
			rotate: ['Поверни устройство набок', 'Лавка помещается только в горизонтальном экране. Ночь подождёт: игра на паузе.', 'Играть на весь экран'],
			lines: ['Прогреваем лавку...', 'Точим ножницы...', 'Считаем снежинки...', 'Просим кота не лезть в бумагу...',
				'Загибаем первые уголки...', 'Начищаем колокольчик...', 'Заворачиваем загрузку...'],
		},
	}[lang];

	// --- Игрушки демки: размер в единицах игры (scripts/data.gd), вид с полки и вид сверху ---------------------
	const TOYS = [
		['bear', 150, 180, 'item_bear', 'top_bear', 'Teddy bear', 'Плюшевый мишка'],
		['ball', 150, 150, 'item_ball', 'top_ball', 'Football', 'Футбольный мяч'],
		['ornament', 110, 124, 'item_ornament', 'item_ornament', 'Glass ornament', 'Ёлочный шар'],
		['train', 232, 66, 'item_train', 'top_train', 'Toy train', 'Паровозик'],
		['bear_mid', 150, 180, 'item_bear_mid', 'top_bear_mid', 'Plush bear with scarf', 'Мишка в шарфе'],
		['ball_mid', 150, 150, 'item_ball_mid', 'top_ball_mid', 'Leather ball', 'Кожаный мяч'],
		['ornament_mid', 110, 124, 'item_ornament_mid', 'top_ornament_mid', 'Painted ornament', 'Расписной шар'],
		['train_mid', 232, 66, 'item_train_mid', 'top_train_mid', 'Wooden train set', 'Деревянный поезд'],
	].map(function (t) {
		return { id: t[0], w: t[1], h: t[2], front: picture(t[3]), top: picture(t[4]), name: lang === 'ru' ? t[6] : t[5] };
	});

	function picture(name) {
		const img = new Image();
		img.src = ART + name + '.png';
		return img;
	}

	function loaded(img) {
		return img.complete && img.naturalWidth > 0;
	}

	// --- Коробка (числа из scripts/box_pack.gd) ----------------------------------------------------------------
	const BOX = { w: 250, h: 196 };   // одна на все игрушки: влезают и паровоз, и мишка
	const DEPTH = Math.min(BOX.w, BOX.h) * 0.5;
	const OPEN = 2.75;
	const WALL = 9;
	const SETTLE = 0.8;
	const INK = '#2a1a14';
	const COL = [185, 138, 94];       // крафтовая коробка: Data.BOXES[0]
	const LID = [168, 124, 82];
	const grain = picture('topper');
	const brand = picture(lang === 'ru' ? 'brand_burn_ru' : 'brand_burn');
	let mark = null;                  // клеймо, перекрашенное в цвет выжженного
	const shadows = new Map();        // картинка игрушки -> её чёрный силуэт

	function rgb(c, a) {
		return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + (a === undefined ? 1 : a) + ')';
	}

	function darker(c, f) {
		return [c[0] * (1 - f), c[1] * (1 - f), c[2] * (1 - f)];
	}

	function lighter(c, f) {
		return [c[0] + (255 - c[0]) * f, c[1] + (255 - c[1]) * f, c[2] + (255 - c[2]) * f];
	}

	function clamp01(x) {
		return Math.max(0, Math.min(1, x));
	}

	function span(t, a, b) {
		return clamp01((t - a) / (b - a));
	}

	function smooth(k) {
		return k * k * (3 - 2 * k);
	}

	function mix(a, b, k) {
		return a + (b - a) * k;
	}

	function inked() {
		if (mark || !loaded(brand)) {
			return mark;
		}
		mark = document.createElement('canvas');
		mark.width = brand.naturalWidth;
		mark.height = brand.naturalHeight;
		const g = mark.getContext('2d');
		g.drawImage(brand, 0, 0);
		g.globalCompositeOperation = 'source-in';
		g.fillStyle = 'rgba(61,28,10,0.82)';
		g.fillRect(0, 0, mark.width, mark.height);
		return mark;
	}

	function silhouette(img) {
		let s = shadows.get(img);
		if (!s) {
			s = document.createElement('canvas');
			s.width = img.naturalWidth;
			s.height = img.naturalHeight;
			const g = s.getContext('2d');
			g.drawImage(img, 0, 0);
			g.globalCompositeOperation = 'source-in';
			g.fillStyle = '#000';
			g.fillRect(0, 0, s.width, s.height);
			shadows.set(img, s);
		}
		return s;
	}

	// --- Рисование ----------------------------------------------------------------------------------------------
	const stage = document.getElementById('loader-stage');
	const ctx = stage.getContext('2d');
	let boil = 0;   // номер кадра «кипящего» контура, 12 раз в секунду

	function jitter(a, b) {
		let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663);
		h = Math.imul(h ^ (h >>> 13), 1274126177);
		return (h & 0xFFFF) / 65535 - 0.5;
	}

	function path(pts) {
		ctx.beginPath();
		ctx.moveTo(pts[0][0], pts[0][1]);
		for (let i = 1; i < pts.length; i++) {
			ctx.lineTo(pts[i][0], pts[i][1]);
		}
		ctx.closePath();
	}

	function fill(pts, color) {
		path(pts);
		ctx.fillStyle = color;
		ctx.fill();
	}

	function stroke(pts, width) {
		const base = Math.floor(pts[0][0] * 7 + pts[0][1] * 13);
		path(pts.map(function (p, i) {
			return [p[0] + jitter(base + i, boil) * 0.6, p[1] + jitter(boil, base + i + 91) * 0.6];
		}));
		ctx.strokeStyle = INK;
		ctx.lineWidth = width;
		ctx.lineJoin = 'round';
		ctx.stroke();
	}

	function line(a, b, color, width) {
		ctx.beginPath();
		ctx.moveTo(a[0], a[1]);
		ctx.lineTo(b[0], b[1]);
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.stroke();
	}

	function rect(x, y, w, h) {
		return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
	}

	function area(pts) {
		let s = 0;
		for (let i = 0; i < pts.length; i++) {
			const a = pts[i];
			const b = pts[(i + 1) % pts.length];
			s += a[0] * b[1] - b[0] * a[1];
		}
		return Math.abs(s) * 0.5;
	}

	// Треугольник картинки img (точки uv в долях картинки) растянуть на треугольник p.
	function warp(img, uv, p) {
		const w = img.naturalWidth || img.width;
		const h = img.naturalHeight || img.height;
		const x0 = uv[0][0] * w, y0 = uv[0][1] * h;
		const x1 = uv[1][0] * w, y1 = uv[1][1] * h;
		const x2 = uv[2][0] * w, y2 = uv[2][1] * h;
		const d = x0 * (y1 - y2) + x1 * (y2 - y0) + x2 * (y0 - y1);
		if (Math.abs(d) < 1e-6) {
			return;
		}
		const solve = function (a, b, c) {
			return [
				(a * (y1 - y2) + b * (y2 - y0) + c * (y0 - y1)) / d,
				(a * (x2 - x1) + b * (x0 - x2) + c * (x1 - x0)) / d,
				(a * (x1 * y2 - x2 * y1) + b * (x2 * y0 - x0 * y2) + c * (x0 * y1 - x1 * y0)) / d,
			];
		};
		const mx = solve(p[0][0], p[1][0], p[2][0]);
		const my = solve(p[0][1], p[1][1], p[2][1]);
		// чуть раздуть треугольник, чтобы между соседними не было волосяной щели
		const cx = (p[0][0] + p[1][0] + p[2][0]) / 3;
		const cy = (p[0][1] + p[1][1] + p[2][1]) / 3;
		const grown = p.map(function (q) {
			const len = Math.hypot(q[0] - cx, q[1] - cy) || 1;
			return [q[0] + (q[0] - cx) / len * 0.7, q[1] + (q[1] - cy) / len * 0.7];
		});
		ctx.save();
		path(grown);
		ctx.clip();
		ctx.transform(mx[0], my[0], mx[1], my[1], mx[2], my[2]);
		ctx.drawImage(img, 0, 0);
		ctx.restore();
	}

	function textured(img, quad, uv) {
		warp(img, [uv[0], uv[1], uv[2]], [quad[0], quad[1], quad[2]]);
		warp(img, [uv[0], uv[2], uv[3]], [quad[0], quad[2], quad[3]]);
	}

	// Насколько открыта створка (радианы): открывается с запасом и чуть откатывается.
	function flapAngle(t, openAt) {
		const o = span(t, openAt, openAt + 0.34);
		return OPEN * (smooth(o) + 0.07 * Math.sin(o * Math.PI) * o);
	}

	// Створка. inward — от петли к середине коробки. На длинных створках половинки клейма.
	function flap(inward, ang, squash, marked) {
		const across = inward[0] === 0;
		const longSide = across === (BOX.w >= BOX.h);
		const reach = (across ? BOX.h : BOX.w) * 0.5;
		const hinge = [-inward[0] * reach, -inward[1] * reach];
		const along = across ? [1, 0] : [0, 1];
		const hw = across ? BOX.w * 0.5 * (1 + squash) : BOX.h * 0.5 * (1 - squash);
		const proj = function (u, s) {
			const z = s * Math.sin(ang);
			const wide = u * (1 + z * 0.0022);
			return [hinge[0] + inward[0] * s * Math.cos(ang) + along[0] * wide,
				hinge[1] + inward[1] * s * Math.cos(ang) + along[1] * wide - z * 0.2];
		};
		const quad = [proj(-hw, 0), proj(hw, 0), proj(hw, DEPTH), proj(-hw, DEPTH)];
		const outer = Math.cos(ang) >= 0;
		if (ang > 0.05) {
			const drop = Math.sin(ang);
			const shade = quad.map(function (p) { return [p[0] + 9 * drop, p[1] + 15 * drop]; });
			if (area(shade) > 40) {
				fill(shade, 'rgba(0,0,0,0.16)');
			}
		}
		if (area(quad) < 40) {
			line(quad[3], quad[2], INK, 5);
			return;
		}
		let face = outer ? LID : lighter(COL, 0.2);
		if (!longSide && outer) {
			face = darker(LID, 0.07);
		}
		face = darker(face, 0.2 * Math.max(0, Math.sin(ang)));
		fill(quad, rgb(face));
		if (loaded(grain)) {
			ctx.globalAlpha = 0.34;
			textured(grain, quad, [[0.14, 0.2], [0.86, 0.2], [0.86, 0.7], [0.14, 0.7]]);
			ctx.globalAlpha = 1;
		}
		const burn = inked();
		if (outer && marked && burn) {
			const m = Math.min(BOX.w, BOX.h) * 0.82;
			const from = DEPTH - m * 0.5;
			const n = 4;
			for (let k = 0; k < n; k++) {
				const s0 = mix(from, DEPTH - 0.5, k / n);
				const s1 = mix(from, DEPTH - 0.5, (k + 1) / n);
				const corners = [[-m * 0.5, s0], [m * 0.5, s0], [m * 0.5, s1], [-m * 0.5, s1]];
				const strip = corners.map(function (c) { return proj(c[0], c[1]); });
				if (area(strip) < 4) {
					continue;
				}
				// где эта точка окажется на закрытой коробке, то место клейма она и несёт
				const uv = corners.map(function (c) {
					return [(hinge[0] + inward[0] * c[1] + along[0] * c[0]) / m + 0.5,
						(hinge[1] + inward[1] * c[1] + along[1] * c[0]) / m + 0.5];
				});
				textured(burn, strip, uv);
			}
		} else if (!outer) {
			[0.14, 0.5, 0.72].forEach(function (s) {
				line(proj(-hw + 8, DEPTH * s), proj(hw - 8, DEPTH * s), rgb(darker(face, 0.14)), 2);
			});
		}
		stroke(quad, 3.5);
		line(proj(-hw + 3, DEPTH - 4), proj(hw - 3, DEPTH - 4), rgb(lighter(face, 0.26)), 2.2);
	}

	function tray() {
		const x = -BOX.w / 2, y = -BOX.h / 2;
		const outer = rect(x, y, BOX.w, BOX.h);
		fill(outer, rgb(darker(COL, 0.08)));
		stroke(outer, 4);
		const ix = x + WALL, iy = y + WALL, iw = BOX.w - 2 * WALL, ih = BOX.h - 2 * WALL;
		ctx.fillStyle = rgb(darker(COL, 0.38));
		ctx.fillRect(ix, iy, iw, ih);
		for (let i = 0; i < 5; i++) {
			const d = i * 3.2;
			ctx.fillStyle = 'rgba(0,0,0,' + (0.2 - 0.038 * i) + ')';
			ctx.fillRect(ix, iy + d, iw, 3.4);
			ctx.fillStyle = 'rgba(0,0,0,' + (0.16 - 0.03 * i) + ')';
			ctx.fillRect(ix + d, iy, 3.4, ih);
		}
		stroke(rect(ix, iy, iw, ih), 2.5);
	}

	// Игрушка: тень под ней тем дальше и мягче, чем выше её подняли.
	function drawToy(img, x, y, w, h, high, squash, alpha) {
		if (!loaded(img)) {
			return;
		}
		const sx = x + 4 + 16 * high;
		const sy = y + 6 + 26 * high;
		ctx.globalAlpha = (0.3 - 0.13 * high) * alpha;
		ctx.drawImage(silhouette(img), sx - w / 2, sy - h / 2, w, h);
		ctx.globalAlpha = alpha;
		const dw = w * (1 + squash), dh = h * (1 - squash);
		ctx.drawImage(img, x - dw / 2, y - dh / 2, dw, dh);
		ctx.globalAlpha = 1;
	}

	// Размер картинки, вписанной в размер игрушки.
	function fitted(img, toy) {
		if (!loaded(img)) {
			return [toy.w, toy.h];
		}
		const k = Math.min(toy.w / img.naturalWidth, toy.h / img.naturalHeight);
		return [img.naturalWidth * k, img.naturalHeight * k];
	}

	// --- Ход игры -----------------------------------------------------------------------------------------------
	const SPEED = calm ? 2.5 : 1;
	const ENTER = 0.5;      // коробка приезжает слева
	const OPEN_AT = 0.32;   // с этого мига раскрываются створки
	const READY = 1.0;      // можно класть
	const FLY = 0.42;       // игрушка долетает до места над коробкой
	const DROP = 0.64;      // опускается внутрь
	const BOUNCE = 0.8;     // пружинит
	const LEAVE_AT = 0.88;  // и коробка сразу уезжает
	const LEAVE = 0.6;
	let boxes = [];         // {age, toy, put, from, out}
	let pending = null;     // нажали, пока коробка ещё не раскрылась
	let view = { w: 0, h: 0, dpr: 1, cx: 0, cy: 0, k: 1 };

	function newBox() {
		return { age: 0, toy: null, put: 0, from: null, out: -1 };
	}

	function current() {
		return boxes[boxes.length - 1];
	}

	function layout() {
		const w = root.clientWidth;
		const h = root.clientHeight;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		const top = document.getElementById('loader-top').getBoundingClientRect().bottom;
		const bottom = document.getElementById('loader-foot').getBoundingClientRect().top;
		const table = Math.max(w / 1920, h / 1080) * 1.5;   // единица игры на фоне со столом
		const k = Math.max(0.2, Math.min(table, (bottom - top) / (BOX.h + DEPTH * 1.9 + 8), w / (BOX.w + DEPTH * 1.9 + 40)));
		view = { w: w, h: h, dpr: dpr, cx: w / 2, cy: (top + bottom) / 2, k: k };
		stage.width = Math.round(w * dpr);
		stage.height = Math.round(h * dpr);
	}

	// Где коробка по горизонтали (в единицах игры от середины экрана).
	function boxX(box) {
		const far = BOX.w / 2 + DEPTH + 30;
		if (box.out >= 0) {
			const k = clamp01(box.out / LEAVE);
			return k * k * ((view.w - view.cx) / view.k + far);
		}
		const k = clamp01(box.age / ENTER);
		return -Math.pow(1 - k, 3) * (view.cx / view.k + far);
	}

	function choose(toy, card) {
		const box = current();
		if (!box || box.toy || box.age < READY) {
			pending = { toy: toy, card: card };
			return;
		}
		const r = card.querySelector('img').getBoundingClientRect();
		box.toy = toy;
		box.put = 0;
		box.from = { x: (r.left + r.width / 2 - view.cx) / view.k, y: (r.top + r.height / 2 - view.cy) / view.k,
			w: r.width / view.k, h: r.height / view.k };
		card.classList.remove('picked');
		void card.offsetWidth;   // перезапустить отскок карточки
		card.classList.add('picked');
	}

	function step(dt) {
		boxes.forEach(function (box) {
			box.age += dt;
			if (box.toy) {
				box.put += dt;
			}
			if (box.out >= 0) {
				box.out += dt;
			}
		});
		const box = current();
		if (box.toy && box.out < 0 && box.put >= LEAVE_AT) {
			box.out = 0;
		}
		if (box.out >= 0.18) {
			boxes.push(newBox());
		}
		boxes = boxes.filter(function (b) { return b.out < LEAVE; });
		if (pending && current().age >= READY && !current().toy) {
			const next = pending;
			pending = null;
			choose(next.toy, next.card);
		}
	}

	function drawBox(box) {
		const x = boxX(box);
		ctx.save();
		ctx.translate(x, 0);
		const squash = Math.sin(span(box.put, DROP, BOUNCE) * Math.PI) * 0.04;
		fill(rect(-BOX.w / 2 + 7, -BOX.h / 2 + 10, BOX.w, BOX.h), 'rgba(0,0,0,0.28)');
		tray();
		const inside = box.toy && box.put >= (FLY + DROP) / 2;
		if (inside) {
			drawFlying(box, x, squash);
		}
		const t = box.age - OPEN_AT;
		const wide = BOX.w >= BOX.h;
		const longIn = wide ? [0, 1] : [1, 0];
		const shortIn = wide ? [1, 0] : [0, 1];
		const neg = function (v) { return [-v[0] || 0, -v[1] || 0]; };
		const top = flapAngle(t, 0), bottom = flapAngle(t, 0.1), left = flapAngle(t, 0.28), right = flapAngle(t, 0.34);
		flap(shortIn, left, squash, false);
		flap(neg(shortIn), right, squash, false);
		const long = [[longIn, top], [neg(longIn), bottom]];
		if (bottom < top) {
			long.reverse();   // открытая сильнее — поверх
		}
		long.forEach(function (f) { flap(f[0], f[1], squash, true); });
		if (top < 0.02 && bottom < 0.02) {
			line([-BOX.w / 2 + 3, 0], [BOX.w / 2 - 3, 0], INK, 3.5);
		}
		if (box.toy && !inside) {
			drawFlying(box, x, 0);
		}
		// искры и картонная пыль, когда игрушка легла
		const puff = span(box.put, DROP, DROP + 0.35);
		if (box.toy && puff > 0 && puff < 1) {
			for (let i = 0; i < 14; i++) {
				const side = i % 2 === 0 ? -1 : 1;
				ctx.beginPath();
				ctx.arc(side * (BOX.w / 2 + 8 + puff * (22 + (i % 5) * 7)), ((i % 7) - 3) * BOX.h * 0.14,
					(4.5 - (i % 3)) * (1 - puff), 0, Math.PI * 2);
				ctx.fillStyle = 'rgba(255,237,184,' + 0.85 * (1 - puff) + ')';
				ctx.fill();
			}
		}
		ctx.restore();
	}

	// Путь игрушки: с полки по дуге на место над коробкой, потом вниз внутрь. offset — сдвиг самой коробки.
	function drawFlying(box, offset, squash) {
		const toy = box.toy;
		const top = fitted(toy.top, toy);
		const hoverY = -BOX.h / 2 - top[1] * 0.35 - 20;
		const fly = smooth(span(box.put, 0, FLY));
		const down = smooth(span(box.put, FLY, DROP));
		const bounce = Math.sin(span(box.put, DROP - 0.02, BOUNCE) * Math.PI) * 5;
		const from = box.from;
		// пока игрушка не в коробке, она не едет вместе с ней
		const x = mix(from.x - offset * (1 - down), 0, fly);
		const lift = Math.sin(fly * Math.PI) * 26;
		const y = mix(mix(from.y, hoverY, fly) - lift, 0, down) - bounce;
		const high = fly * (1 - down);
		const size = 1 + 0.14 * high - (1 - SETTLE) * down;
		const turn = span(box.put, 0.08, FLY * 0.85);   // вид с полки сменяется видом сверху
		const w = mix(from.w, top[0], fly) * size;
		if (turn < 1) {
			drawToy(toy.front, x, y, w, w * from.h / from.w, high, squash, 1 - turn);
		}
		if (turn > 0) {
			drawToy(toy.top, x, y, w, w * top[1] / top[0], high, squash, turn);
		}
	}

	function draw() {
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, stage.width, stage.height);
		const s = view.dpr * view.k;
		ctx.setTransform(s, 0, 0, s, view.dpr * view.cx, view.dpr * view.cy);
		boxes.slice().reverse().forEach(drawBox);   // уезжающая — поверх новой
	}

	// --- Лента игрушек ------------------------------------------------------------------------------------------
	const strip = document.getElementById('loader-toys');
	const prev = document.getElementById('loader-prev');
	const next = document.getElementById('loader-next');
	let dragged = false;

	TOYS.forEach(function (toy) {
		const card = document.createElement('button');
		card.type = 'button';
		card.className = 'loader-toy';
		card.setAttribute('aria-label', toy.name);
		card.title = toy.name;
		const img = new Image();
		img.src = toy.front.src;
		img.alt = '';
		img.draggable = false;
		card.appendChild(img);
		card.addEventListener('click', function () {
			if (!dragged) {
				engage();
				choose(toy, card);
			}
		});
		strip.appendChild(card);
	});

	function arrows() {
		const more = strip.scrollWidth - strip.clientWidth;
		prev.classList.toggle('off', strip.scrollLeft <= 2);
		next.classList.toggle('off', strip.scrollLeft >= more - 2);
	}

	function slide(side) {
		engage();
		strip.scrollBy({ left: side * strip.clientWidth * 0.7, behavior: calm ? 'auto' : 'smooth' });
	}

	prev.setAttribute('aria-label', TEXT.prev);
	next.setAttribute('aria-label', TEXT.next);
	prev.addEventListener('click', function () { slide(-1); });
	next.addEventListener('click', function () { slide(1); });
	strip.addEventListener('scroll', arrows, { passive: true });
	// колесо мыши крутит ленту вбок
	strip.addEventListener('wheel', function (ev) {
		if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
			strip.scrollLeft += ev.deltaY;
			ev.preventDefault();
		}
		engage();
	}, { passive: false });
	// мышью ленту можно тянуть (пальцем она листается сама)
	let drag = null;
	strip.addEventListener('pointerdown', function (ev) {
		dragged = false;
		if (ev.pointerType === 'mouse' && ev.button === 0) {
			drag = { x: ev.clientX, left: strip.scrollLeft };
		}
	});
	window.addEventListener('pointermove', function (ev) {
		if (!drag) {
			return;
		}
		if (Math.abs(ev.clientX - drag.x) > 6) {
			dragged = true;
		}
		if (dragged) {
			strip.scrollLeft = drag.left - (ev.clientX - drag.x);
		}
	});
	window.addEventListener('pointerup', function () {
		drag = null;
		setTimeout(function () { dragged = false; }, 0);
	});

	// --- Полоса загрузки и вход в лавку -------------------------------------------------------------------------
	const bar = document.getElementById('loader-bar');
	const barFill = document.getElementById('loader-fill');
	const text = document.getElementById('loader-text');
	const hint = document.getElementById('loader-hint');
	const play = document.getElementById('loader-play');
	const started = performance.now();
	let engaged = false;
	let isReady = false;
	let hideTimer = 0;
	let alive = true;
	let lineIdx = 0;
	let lineAt = -1e9;
	let last = 0;
	let drawnBoil = -1;

	hint.textContent = TEXT.hint;
	play.textContent = TEXT.play;
	const turnTexts = document.querySelectorAll('#rotate .rotate-title, #rotate .rotate-text, #rotate-full');
	turnTexts.forEach(function (el, i) { el.textContent = TEXT.rotate[i]; });

	function hide() {
		if (!alive || root.classList.contains('done')) {
			return;
		}
		root.classList.add('done');
		const canvas = document.getElementById('canvas');
		if (canvas) {
			canvas.focus();
		}
		setTimeout(function () {
			alive = false;
			root.remove();
		}, 800);
	}

	function offerPlay() {
		clearTimeout(hideTimer);
		hint.textContent = TEXT.readyHint;
		bar.hidden = true;
		text.hidden = true;
		play.hidden = false;
	}

	// Тронули экран: игрок занят, сами не уходим, а ждём кнопку.
	function engage() {
		if (engaged) {
			return;
		}
		engaged = true;
		if (isReady && !hold) {
			offerPlay();
		}
	}

	root.addEventListener('pointerdown', engage);
	play.addEventListener('click', hide);

	function frame(now) {
		if (!alive) {
			return;
		}
		// пока грузится игра, кадры бывают редкими: ход не замедляем, но и не перепрыгиваем через всю анимацию
		const dt = Math.min((now - last) / 1000, 0.1) * SPEED;
		last = now;
		if (now - lineAt > 2600) {
			lineAt = now;
			text.textContent = TEXT.lines[lineIdx % TEXT.lines.length];
			lineIdx += 1;
		}
		step(dt);
		boil = calm ? 0 : Math.floor(now / 1000 * 12);
		const moving = boxes.some(function (b) { return b.age < READY + 0.1 || b.toy || b.out >= 0; });
		if (moving || boil !== drawnBoil) {   // пока всё стоит, перерисовываем только «кипящий» контур
			drawnBoil = boil;
			draw();
		}
		requestAnimationFrame(frame);
	}

	function relayout() {
		if (alive) {
			layout();
			arrows();
			drawnBoil = -1;
		}
	}

	window.addEventListener('resize', relayout);
	strip.querySelectorAll('img').forEach(function (img) { img.addEventListener('load', arrows); });
	document.documentElement.lang = lang;
	boxes = [newBox()];
	relayout();
	last = performance.now();
	requestAnimationFrame(frame);

	window.SSNGLoader = {
		progress: function (done, total) {
			if (done > 0 && total > 0) {
				bar.classList.remove('indeterminate');
				barFill.style.width = Math.min(100, Math.round(done * 100 / total)) + '%';
			} else {
				bar.classList.add('indeterminate');
			}
		},
		ready: function () {
			isReady = true;
			bar.classList.remove('indeterminate');
			barFill.style.width = '100%';
			if (hold) {
				return;
			}
			if (engaged) {
				offerPlay();
			} else {
				hideTimer = setTimeout(hide, Math.max(0, MIN_SHOW_MS - (performance.now() - started)));
			}
		},
		fail: function () {
			alive = false;
			root.style.display = 'none';
		},
	};
}());
