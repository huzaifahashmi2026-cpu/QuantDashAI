import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sma,
  ema,
  calculateRSI,
  calculateMACD,
  calculateATR,
  calculateBollingerBands,
  calculateADX,
  computeIndicatorSeries,
  getLatestIndicatorSnapshot,
} from './indicators';
import { generateQuantSignal } from './signals';
import type { Candle } from '../types/market';

function makeCandles(closes: number[], volatility = 1.5): Candle[] {
  const start = 1700000000000;
  return closes.map((close, idx) => {
    const open = idx === 0 ? close * 0.999 : closes[idx - 1];
    return {
      time: start + idx * 3600_000,
      open,
      high: Math.max(open, close) + volatility,
      low: Math.min(open, close) - volatility,
      close,
      volume: 1000 + (idx % 7) * 180,
    };
  });
}

test('sma computes exact rolling mean with leading NaNs', () => {
  const out = sma([10, 20, 30, 40, 50], 3);
  assert.ok(Number.isNaN(out[0]));
  assert.ok(Number.isNaN(out[1]));
  assert.equal(out[2], 20);
  assert.equal(out[3], 30);
  assert.equal(out[4], 40);
});

test('ema starts with sma seed and responds smoothly to price changes', () => {
  const out = ema([10, 10, 10, 20, 20], 3);
  assert.ok(Number.isNaN(out[0]));
  assert.ok(Number.isNaN(out[1]));
  assert.equal(out[2], 10);
  assert.equal(out[3], 15);
  assert.equal(out[4], 17.5);
});

test('calculateRSI stays bounded [0, 100] and reflects monotonic trends', () => {
  const rising = Array.from({ length: 40 }, (_, i) => 100 + i * 2);
  const rsiUp = calculateRSI(rising, 14);
  assert.equal(rsiUp[rsiUp.length - 1], 100);

  const falling = Array.from({ length: 40 }, (_, i) => 200 - i * 2);
  const rsiDown = calculateRSI(falling, 14);
  assert.equal(rsiDown[rsiDown.length - 1], 0);

  const flat = Array.from({ length: 40 }, () => 100);
  const rsiFlat = calculateRSI(flat, 14);
  assert.equal(rsiFlat[rsiFlat.length - 1], 50);

  const wave = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i * 0.4) * 10);
  const rsiWave = calculateRSI(wave, 14);
  for (let i = 14; i < rsiWave.length; i++) {
    assert.ok(rsiWave[i] >= 0 && rsiWave[i] <= 100);
  }
});

test('calculateMACD produces coherent line, signal, and histogram', () => {
  const closes = Array.from({ length: 80 }, (_, i) => 100 + i * 0.5 + Math.sin(i * 0.3) * 4);
  const { macdLine, signalLine, histogram } = calculateMACD(closes, 12, 26, 9);
  const last = closes.length - 1;
  assert.ok(Number.isFinite(macdLine[last]));
  assert.ok(Number.isFinite(signalLine[last]));
  assert.ok(Math.abs(histogram[last] - (macdLine[last] - signalLine[last])) < 1e-9);
});

test('calculateATR and calculateBollingerBands respect invariants', () => {
  const candles = makeCandles(
    Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i * 0.25) * 6),
    2
  );
  const atr = calculateATR(
    candles.map((c) => c.high),
    candles.map((c) => c.low),
    candles.map((c) => c.close),
    14
  );
  assert.ok(atr[atr.length - 1] > 0);

  const bb = calculateBollingerBands(
    candles.map((c) => c.close),
    20,
    2
  );
  const last = candles.length - 1;
  assert.ok(bb.upper[last] > bb.middle[last]);
  assert.ok(bb.middle[last] > bb.lower[last]);

  const adx = calculateADX(
    candles.map((c) => c.high),
    candles.map((c) => c.low),
    candles.map((c) => c.close),
    14
  );
  assert.ok(Number.isFinite(adx[last]) && adx[last] >= 0 && adx[last] <= 100);
});

test('generateQuantSignal emits valid RR target structure and 5 factors', () => {
  const closes = Array.from({ length: 120 }, (_, i) => 50000 + i * 120 + Math.sin(i * 0.35) * 350);
  const candles = makeCandles(closes, 180);
  const series = computeIndicatorSeries(candles);
  assert.equal(series.length, candles.length);

  const snap = getLatestIndicatorSnapshot(candles);
  assert.ok(snap !== null);

  const sig = generateQuantSignal('BTC/USDT', '1h', candles, 'binance-ws', {
    tpAtrMultiplier: 2.4,
    slAtrMultiplier: 1.2,
  });
  assert.ok(sig !== null);
  assert.equal(sig.factors.length, 5);
  assert.equal(sig.riskReward, 2);
  assert.ok(sig.confidence >= 45 && sig.confidence <= 97);
  if (sig.direction === 'SELL') {
    assert.ok(sig.takeProfit < sig.entry);
    assert.ok(sig.stopLoss > sig.entry);
  } else {
    assert.ok(sig.takeProfit > sig.entry);
    assert.ok(sig.stopLoss < sig.entry);
  }
});
