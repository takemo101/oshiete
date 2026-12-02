// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Md } from '../../src/web/markdown/Md';
import { ZoomViewer } from '../../src/web/markdown/ZoomViewer';
import { opensZoom } from '../../src/web/markdown/zoom-gesture';
import {
  clampPan,
  clampScale,
  fitPose,
  fitScale,
  isClickGesture,
  pinchPose,
  toggleScale,
  wheelFactor,
  ZOOM_MAX,
  zoomAt,
} from '../../src/web/markdown/zoom-math';
import { useZoom } from '../../src/web/markdown/zoom-store';
import { cloneSvgForZoom, svgNaturalSize } from '../../src/web/markdown/zoom-svg';
import { installBrowserFakes } from './support';

describe('拡大表示の計算', () => {
  const view = { w: 1000, h: 800 };

  it('全体表示：画像は最大 2 倍・図は窓いっぱいまで。窓に収まらないものは、縮める', () => {
    expect(fitScale({ w: 100, h: 50 }, view, 'image')).toBe(2);
    expect(fitScale({ w: 100, h: 50 }, view, 'svg')).toBeCloseTo((1000 * 0.92) / 100);
    expect(fitScale({ w: 4000, h: 1000 }, view, 'image')).toBeCloseTo((1000 * 0.92) / 4000);
    expect(fitScale({ w: 0, h: 0 }, view, 'image')).toBe(1);
  });

  it('倍率の下限は全体表示・上限は 800%（全体表示がそれより大きければ、全体表示）', () => {
    expect(clampScale(0.1, 0.5)).toBe(0.5);
    expect(clampScale(100, 0.5)).toBe(ZOOM_MAX);
    expect(clampScale(3, 0.5)).toBe(3);
    expect(clampScale(5, 12)).toBe(12);
  });

  it('ズーム：カーソルの下の点が動かない。全体表示まで戻すと、中央に戻る', () => {
    const nat = { w: 400, h: 300 };
    const fit = 1;
    const cursor = { x: 50, y: -50 };
    const before = fitPose(fit);
    const zoomed = zoomAt(before, nat, view, fit, 4, cursor); // 1600×1200 になり、窓（1000×800）より大きい
    // カーソルの下の、中身の点（中身の中心からの距離 / 倍率）が、変わらない
    expect((cursor.x - zoomed.x) / zoomed.scale).toBeCloseTo((cursor.x - before.x) / before.scale);
    expect((cursor.y - zoomed.y) / zoomed.scale).toBeCloseTo((cursor.y - before.y) / before.scale);
    expect(zoomAt(zoomed, nat, view, fit, 0.2, cursor)).toEqual(fitPose(fit));
  });

  it('移動：窓より大きい方向だけ動き、縁は窓の縁を越えない', () => {
    const nat = { w: 400, h: 300 };
    expect(clampPan({ scale: 4, x: 9999, y: 9999 }, nat, view)).toEqual({ scale: 4, x: 300, y: 200 }); // 1600×1200 が 1000×800 の窓
    expect(clampPan({ scale: 1, x: 50, y: -50 }, nat, view)).toEqual({ scale: 1, x: 0, y: 0 }); // 収まる方向は、中央
  });

  it('ピンチ：指を広げると、中点の下の点が動かないまま拡大する。中点が動けば、その分だけパンする', () => {
    const nat = { w: 400, h: 300 };
    const fit = 1;
    const center = { x: 500, y: 400 };
    const from = { dist: 100, mid: { x: 600, y: 400 } };
    // 指を 4 倍に広げて、中点は動かさない（1600×1200 になり、窓より大きい）
    const zoomed = pinchPose(fitPose(fit), nat, view, fit, from, { dist: 400, mid: from.mid }, center);
    expect(zoomed.scale).toBe(4);
    const cursor = { x: from.mid.x - center.x, y: from.mid.y - center.y };
    expect((cursor.x - zoomed.x) / zoomed.scale).toBeCloseTo(cursor.x); // 中点の下の、中身の点（倍率 1 のときは cursor.x）
    // 同じ距離のまま、中点が右へ 30px：パンも 30px 右（範囲内）
    const panned = pinchPose(zoomed, nat, view, fit, from, { dist: 100, mid: { x: 630, y: 400 } }, center);
    expect(panned.scale).toBe(4);
    expect(panned.x).toBeCloseTo(zoomed.x + 30);
  });

  it('ピンチ：全体表示まで縮めると中央へ戻る。拡大の上限・パンの範囲を越えない。距離 0 からは、動かさない', () => {
    const nat = { w: 400, h: 300 };
    const fit = 1;
    const center = { x: 500, y: 400 };
    const big = zoomAt(fitPose(fit), nat, view, fit, 4, { x: 0, y: 0 });
    const from = { dist: 400, mid: { x: 500, y: 400 } };
    expect(pinchPose(big, nat, view, fit, from, { dist: 10, mid: from.mid }, center)).toEqual(fitPose(fit));
    expect(pinchPose(fitPose(fit), nat, view, fit, from, { dist: 40000, mid: from.mid }, center).scale).toBe(ZOOM_MAX);
    const dragged = pinchPose(big, nat, view, fit, from, { dist: 400, mid: { x: 9999, y: 9999 } }, center);
    expect(dragged).toEqual({ scale: 4, x: 300, y: 200 });
    const still = fitPose(fit);
    expect(pinchPose(still, nat, view, fit, { dist: 0, mid: from.mid }, from, center)).toBe(still);
  });

  it('ダブルクリック：全体表示 ↔ 等倍（全体表示が等倍以上なら、2 倍）', () => {
    expect(toggleScale(0.5, 0.5)).toBe(1);
    expect(toggleScale(1, 0.5)).toBe(0.5);
    expect(toggleScale(2, 2)).toBe(4);
    expect(toggleScale(4, 2)).toBe(2);
  });

  it('押すとドラッグの境は 4px。ホイールは、上へ回すと拡大', () => {
    expect(isClickGesture({ x: 0, y: 0 }, { x: 2, y: 3 })).toBe(true);
    expect(isClickGesture({ x: 0, y: 0 }, { x: 5, y: 0 })).toBe(false);
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100)).toBeLessThan(1);
  });
});

describe('図の複製（cloneSvgForZoom）：id に接頭辞を付け、参照も書き換える', () => {
  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="mmd1" viewBox="0 0 200 100" aria-labelledby="t1">
    <title id="t1">図</title>
    <style>#mmd1 .node { fill: url(#grad); } #mmd1-x { stroke: #mmd1; }</style>
    <defs><linearGradient id="grad"/><marker id="arrow"/></defs>
    <path id="mmd1-x" d="M0 0" marker-end="url(#arrow)" style="fill:url('#grad')"/>
    <use href="#arrow"/><use xlink:href="#grad"/>
  </svg>`;
  const parse = (): SVGSVGElement => {
    const root = new DOMParser().parseFromString(SVG, 'image/svg+xml').documentElement;
    if (!(root instanceof SVGSVGElement)) throw new Error('svg ではありません');
    return root;
  };

  it('id・url(#…)・href・aria-labelledby・<style> の選択子が、複製の中で閉じている。元は変わらない', () => {
    const original = parse();
    const before = original.outerHTML;
    const clone = cloneSvgForZoom(original);
    expect(original.outerHTML).toBe(before);
    expect(clone.id).toBe('zoom-mmd1');
    expect(clone.getAttribute('aria-labelledby')).toBe('zoom-t1');
    expect(clone.querySelector('#zoom-grad')).not.toBeNull();
    expect(clone.querySelector('#grad')).toBeNull();
    const path = clone.querySelector('#zoom-mmd1-x');
    expect(path?.getAttribute('marker-end')).toBe('url(#zoom-arrow)');
    expect(path?.getAttribute('style')).toBe("fill:url('#zoom-grad')");
    expect(clone.querySelector('use')?.getAttribute('href')).toBe('#zoom-arrow');
    expect(clone.querySelector('use:last-of-type')?.getAttribute('xlink:href')).toBe('#zoom-grad');
    // 長い id（mmd1-x）の先頭が、短い id（mmd1）に、先に当たらない
    expect(clone.querySelector('style')?.textContent).toBe(
      '#zoom-mmd1 .node { fill: url(#zoom-grad); } #zoom-mmd1-x { stroke: #zoom-mmd1; }',
    );
  });

  it('自然な大きさは、viewBox → width・height → 画面の上の大きさの順', () => {
    expect(svgNaturalSize(parse(), { w: 9, h: 9 })).toEqual({ w: 200, h: 100 });
    const sized = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    sized.setAttribute('width', '120');
    sized.setAttribute('height', '60');
    expect(svgNaturalSize(sized, { w: 9, h: 9 })).toEqual({ w: 120, h: 60 });
    const percent = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    percent.setAttribute('width', '100%');
    expect(svgNaturalSize(percent, { w: 30, h: 20 })).toEqual({ w: 30, h: 20 });
  });
});

describe('本文の画像・図を「押した」と見なす操作', () => {
  const click = { button: 0, detail: 1, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

  it('修飾キーつき・右ボタン・4px を超えたドラッグ・文字の選択中は、開かない。キーボードの click は、開く', async () => {
    const box = document.createElement('p');
    box.textContent = '選ぶ文字';
    document.body.append(box);
    const { noteDown } = await import('../../src/web/markdown/zoom-gesture');
    noteDown({ clientX: 10, clientY: 10 });
    expect(opensZoom({ ...click, clientX: 12, clientY: 10 })).toBe(true);
    expect(opensZoom({ ...click, clientX: 30, clientY: 10 })).toBe(false); // ドラッグ
    expect(opensZoom({ ...click, ctrlKey: true, clientX: 10, clientY: 10 })).toBe(false);
    expect(opensZoom({ ...click, shiftKey: true, clientX: 10, clientY: 10 })).toBe(false);
    expect(opensZoom({ ...click, button: 2, clientX: 10, clientY: 10 })).toBe(false);
    expect(opensZoom({ ...click, detail: 0, clientX: 0, clientY: 0 })).toBe(true); // Enter・Space
    const range = document.createRange();
    range.selectNodeContents(box);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    expect(opensZoom({ ...click, clientX: 10, clientY: 10 })).toBe(false); // 文字を選んだあと
    getSelection()?.removeAllRanges();
    box.remove();
  });
});

describe('拡大表示（ZoomViewer）', () => {
  beforeEach(() => {
    installBrowserFakes();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    );
    HTMLElement.prototype.setPointerCapture = vi.fn();
    // 窓いっぱいの 1000×800（jsdom は、配置を持たない：すべて 0 になる）
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 800));
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** 400×300 の画像を開いて、読み込みを済ませる */
  function openImage(onClose = vi.fn()) {
    render(<ZoomViewer target={{ kind: 'image', src: 'data:image/png;base64,AAAA', alt: '図' }} onClose={onClose} />);
    const img = screen.getByAltText('図');
    Object.defineProperty(img, 'naturalWidth', { value: 400 });
    Object.defineProperty(img, 'naturalHeight', { value: 300 });
    fireEvent.load(img);
    return {
      onClose,
      stage: screen.getByTestId('zoom-stage'),
      view: screen.getByTestId('zoom-stage').parentElement as HTMLElement,
    };
  }
  /** ステージの姿勢（`translate(x, y) scale(s)`。ブラウザ・jsdom が 0 を省くので、読み取る） */
  const poseOf = (stage: HTMLElement) => {
    const m = /translate\((-?[\d.]+)px(?:, (-?[\d.]+)px)?\) scale\(([\d.]+)\)/.exec(stage.style.transform);
    return { x: Number(m?.[1]), y: Number(m?.[2] ?? 0), scale: Number(m?.[3]) };
  };
  const pct = () => screen.getByTitle('ズーム倍率（等倍が 100%）').textContent;
  const button = (name: string) => screen.getByRole('button', { name });

  it('開いたときは、全体に合わせて、窓の真ん中（画像は最大 2 倍）', () => {
    const { stage } = openImage();
    expect(screen.getByRole('dialog', { name: '拡大表示' })).toBeInTheDocument();
    expect(pct()).toBe('200%'); // 400×300 を、窓 1000×800 に合わせると 2.3 倍 → 上限 2 倍
    expect(poseOf(stage)).toEqual({ x: 0, y: 0, scale: 2 }); // 中央（窓の中心からのずれが 0）
    expect(button('ズームアウト')).toBeDisabled(); // 全体表示より、小さくはならない
    expect(button('全体に合わせる')).toBeDisabled();
  });

  it('ズームインは 800% で止まる。0 で全体表示へ戻る。−・＋ のキーも効く', async () => {
    const { stage } = openImage();
    await userEvent.keyboard('+');
    expect(pct()).toBe('250%');
    await userEvent.keyboard('-');
    expect(pct()).toBe('200%');
    for (let i = 0; i < 12; i++) await userEvent.click(button('ズームイン'));
    expect(pct()).toBe('800%');
    expect(button('ズームイン')).toBeDisabled();
    await userEvent.keyboard('0');
    expect(pct()).toBe('200%');
    expect(poseOf(stage)).toEqual({ x: 0, y: 0, scale: 2 });
  });

  it('大きな画像は、全体表示が 100% より小さい：「100%」で等倍になる', async () => {
    render(<ZoomViewer target={{ kind: 'image', src: 'data:image/png;base64,AAAA', alt: '図' }} onClose={vi.fn()} />);
    const img = screen.getByAltText('図');
    Object.defineProperty(img, 'naturalWidth', { value: 3000 });
    Object.defineProperty(img, 'naturalHeight', { value: 2000 });
    fireEvent.load(img);
    expect(pct()).toBe('31%'); // 3000×2000 が、窓の 92%・90% に収まる
    await userEvent.click(button('100%'));
    expect(pct()).toBe('100%');
    expect(button('100%')).toBeDisabled();
  });

  it('ホイールで、カーソルを中心にズームする（上へ回すと拡大）', () => {
    const { view, stage } = openImage();
    fireEvent.wheel(view, { deltaY: -200, clientX: 700, clientY: 400 }); // 窓の中心 (500, 400) より右
    const { x, y, scale } = poseOf(stage);
    expect(scale).toBeGreaterThan(2);
    expect(x).toBeLessThan(0); // 右の点が動かないよう、中身が左へ寄る
    expect(y).toBe(0); // 窓の中心の高さ
    fireEvent.wheel(view, { deltaY: 5000, clientX: 700, clientY: 400 });
    expect(pct()).toBe('200%'); // 下限（全体表示）で止まる
  });

  it('ダブルクリックで、全体表示 ↔ 拡大（全体表示が等倍以上なら 2 倍）', () => {
    const { stage } = openImage();
    fireEvent.doubleClick(stage, { clientX: 500, clientY: 400 });
    expect(pct()).toBe('400%');
    fireEvent.doubleClick(stage, { clientX: 500, clientY: 400 });
    expect(pct()).toBe('200%');
  });

  it('ドラッグで移動する。ドラッグの終わりでは、閉じない', async () => {
    const { view, stage, onClose } = openImage();
    fireEvent.doubleClick(stage, { clientX: 500, clientY: 400 }); // 400%
    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: view, coords: { clientX: 500, clientY: 400 } },
      { target: view, coords: { clientX: 450, clientY: 380 } },
      { keys: '[/MouseLeft]', target: view, coords: { clientX: 450, clientY: 380 } },
    ]);
    expect(poseOf(stage)).toEqual({ x: -50, y: -20, scale: 4 });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('背景を押すと閉じる。画像の上を押しても、閉じない。Esc（dialog の close）・「閉じる」でも閉じる', async () => {
    const { view, stage, onClose } = openImage();
    await userEvent.click(stage);
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(view);
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: '閉じる', hidden: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
    act(() => {
      document.querySelector('dialog')?.dispatchEvent(new Event('close')); // Esc
    });
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});

describe('図（mermaid）を拡大するときの複製', () => {
  afterEach(() => {
    useZoom.setState({ zoomed: null });
    Reflect.deleteProperty(globalThis, 'mermaid');
  });

  it('拡大表示へは、id を付け替えた複製を渡す。本文の図は、そのまま', async () => {
    const svg =
      '<svg id="mmd7" viewBox="0 0 100 50"><style>#mmd7 .a{fill:url(#g)}</style><defs><linearGradient id="g"/></defs><rect class="a"/></svg>';
    Reflect.set(globalThis, 'mermaid', { initialize: vi.fn(), render: vi.fn(async () => ({ svg })) });
    const { container } = render(<Md src={'```mermaid\nflowchart LR\n  A-->B\n```'} />);
    await waitFor(() => expect(container.querySelector('.md-mermaid[data-state="done"] svg')).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: '拡大表示：図' }));
    const zoomed = useZoom.getState().zoomed;
    if (zoomed?.kind !== 'svg') throw new Error('図の拡大表示になっていません');
    expect(zoomed.node.id).toBe('zoom-mmd7');
    expect(zoomed.node.querySelector('style')?.textContent).toBe('#zoom-mmd7 .a{fill:url(#zoom-g)}');
    expect(container.querySelector('svg')?.id).toBe('mmd7');
    expect(container.querySelector('svg #g')).not.toBeNull();
  });
});
