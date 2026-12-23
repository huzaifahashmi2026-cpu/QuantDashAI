import type { Candle, IndicatorPoint, IndicatorSnapshot } from '../types/market';

export function sma(data: number[], period: number): number[] {
  const result: number[] = new Array(data.length).fill(NaN);
  if (period <= 0 || data.length < period) return result;

  let windowSum = 0;
  for (let i = 0; i < data.length; i++) {
    windowSum += data[i];
    if (i >= period) {
      windowSum -= data[i - period];
    }
    if (i >= period - 1) {
      result[i] = windowSum / period;
    }
  }
  return result;
}

export function ema(data: number[], period: number): number[] {
  const result: number[] = new Array(data.length).fill(NaN);
  if (period <= 0 || data.length < period) return result;

  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += data[i];
  }
  let emaPrev = sum / period;
  result[period - 1] = emaPrev;

  for (let i = period; i < data.length; i++) {
    emaPrev = (data[i] - emaPrev) * k + emaPrev;
    result[i] = emaPrev;
  }
  return result;
}

/**
 * Wilder's smoothed Relative Strength Index (RSI).
 */
export function calculateRSI(closes: number[], period: number = 14): number[] {
  const rsi: number[] = new Array(closes.length).fill(NaN);
  if (period <= 0 || closes.length <= period) return rsi;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  rsi[period] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const currentGain = diff > 0 ? diff : 0;
    const currentLoss = diff < 0 ? -diff : 0;

    avgGain = (avgGain * (period - 1) + currentGain) / period;
    avgLoss = (avgLoss * (period - 1) + currentLoss) / period;

    if (avgLoss === 0) {
      rsi[i] = avgGain === 0 ? 50 : 100;
    } else {
      const rs = avgGain / avgLoss;
      rsi[i] = 100 - 100 / (1 + rs);
    }
  }
  return rsi;
}

export function calculateMACD(
  closes: number[],
  fastPeriod: number = 12,
  slowPeriod: number = 26,
  signalPeriod: number = 9
): { macdLine: number[]; signalLine: number[]; histogram: number[] } {
  const fastEma = ema(closes, fastPeriod);
  const slowEma = ema(closes, slowPeriod);

  const macdLine: number[] = new Array(closes.length).fill(NaN);
  const validIndices: number[] = [];
  const validMacd: number[] = [];

  for (let i = 0; i < closes.length; i++) {
    if (!Number.isNaN(fastEma[i]) && !Number.isNaN(slowEma[i])) {
      const val = fastEma[i] - slowEma[i];
      macdLine[i] = val;
      validIndices.push(i);
      validMacd.push(val);
    }
  }

  const signalEma = ema(validMacd, signalPeriod);
  const signalLine: number[] = new Array(closes.length).fill(NaN);
  const histogram: number[] = new Array(closes.length).fill(NaN);

  for (let j = 0; j < validIndices.length; j++) {
    const i = validIndices[j];
    const sig = signalEma[j];
    if (!Number.isNaN(sig)) {
      signalLine[i] = sig;
      histogram[i] = macdLine[i] - sig;
    }
  }

  return { macdLine, signalLine, histogram };
}

/**
 * Wilder-smoothed Average True Range (ATR).
 */
export function calculateATR(
  highs: number[],
  lows: number[],
  closes: number[],
  period: number = 14
): number[] {
  const len = Math.min(highs.length, lows.length, closes.length);
  const atr: number[] = new Array(len).fill(NaN);
  if (period <= 0 || len < period) return atr;

  const tr: number[] = new Array(len).fill(0);
  for (let i = 0; i < len; i++) {
    if (i === 0) {
      tr[i] = highs[i] - lows[i];
    } else {
      const hl = highs[i] - lows[i];
      const hpc = Math.abs(highs[i] - closes[i - 1]);
      const lpc = Math.abs(lows[i] - closes[i - 1]);
      tr[i] = Math.max(hl, hpc, lpc);
    }
  }

  let trSum = 0;
  for (let i = 0; i < period; i++) {
    trSum += tr[i];
  }
  let prevAtr = trSum / period;
  atr[period - 1] = prevAtr;

  for (let i = period; i < len; i++) {
    prevAtr = (prevAtr * (period - 1) + tr[i]) / period;
    atr[i] = prevAtr;
  }

  return atr;
}

export function calculateBollingerBands(
  closes: number[],
  period: number = 20,
  multiplier: number = 2
): { upper: number[]; middle: number[]; lower: number[] } {
  const middle = sma(closes, period);
  const upper: number[] = new Array(closes.length).fill(NaN);
  const lower: number[] = new Array(closes.length).fill(NaN);

  for (let i = period - 1; i < closes.length; i++) {
    const mid = middle[i];
    if (Number.isNaN(mid)) continue;
    let sumSq = 0;
    for (let j = 0; j < period; j++) {
      const diff = closes[i - j] - mid;
      sumSq += diff * diff;
    }
    const stdDev = Math.sqrt(sumSq / period);
    upper[i] = mid + multiplier * stdDev;
    lower[i] = mid - multiplier * stdDev;
  }
  return { upper, middle, lower };
}

export function calculateStochasticRSI(
  closes: number[],
  rsiPeriod: number = 14,
  stochPeriod: number = 14
): number[] {
  const rsi = calculateRSI(closes, rsiPeriod);
  const result: number[] = new Array(closes.length).fill(NaN);
  for (let i = rsiPeriod + stochPeriod - 1; i < closes.length; i++) {
    let min = Infinity;
    let max = -Infinity;
    let valid = true;
    for (let j = 0; j < stochPeriod; j++) {
      const val = rsi[i - j];
      if (Number.isNaN(val)) {
        valid = false;
        break;
      }
      if (val < min) min = val;
      if (val > max) max = val;
    }
    if (!valid) continue;
    result[i] = max === min ? 50 : ((rsi[i] - min) / (max - min)) * 100;
  }
  return result;
}

export function calculateADX(
  highs: number[],
  lows: number[],
  closes: number[],
  period: number = 14
): number[] {
  const len = Math.min(highs.length, lows.length, closes.length);
  const adx: number[] = new Array(len).fill(NaN);
  if (len < period * 2) return adx;

  const plusDM: number[] = new Array(len).fill(0);
  const minusDM: number[] = new Array(len).fill(0);
  const tr: number[] = new Array(len).fill(0);

  for (let i = 1; i < len; i++) {
    const upMove = highs[i] - highs[i - 1];
    const downMove = lows[i - 1] - lows[i];
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1])
    );
  }

  let trSmooth = 0;
  let plusSmooth = 0;
  let minusSmooth = 0;
  for (let i = 1; i <= period; i++) {
    trSmooth += tr[i];
    plusSmooth += plusDM[i];
    minusSmooth += minusDM[i];
  }

  const dx: number[] = new Array(len).fill(NaN);
  for (let i = period; i < len; i++) {
    if (i > period) {
      trSmooth = trSmooth - trSmooth / period + tr[i];
      plusSmooth = plusSmooth - plusSmooth / period + plusDM[i];
      minusSmooth = minusSmooth - minusSmooth / period + minusDM[i];
    }
    if (trSmooth === 0) {
      dx[i] = 0;
      continue;
    }
    const plusDI = (plusSmooth / trSmooth) * 100;
    const minusDI = (minusSmooth / trSmooth) * 100;
    const diSum = plusDI + minusDI;
    dx[i] = diSum === 0 ? 0 : (Math.abs(plusDI - minusDI) / diSum) * 100;
  }

  let dxSum = 0;
  let dxStart = period;
  for (let i = dxStart; i < dxStart + period; i++) {
    dxSum += Number.isNaN(dx[i]) ? 0 : dx[i];
  }
  let prevAdx = dxSum / period;
  const firstIdx = period * 2 - 1;
  if (firstIdx < len) {
    adx[firstIdx] = prevAdx;
    for (let i = firstIdx + 1; i < len; i++) {
      prevAdx = (prevAdx * (period - 1) + (Number.isNaN(dx[i]) ? prevAdx : dx[i])) / period;
      adx[i] = prevAdx;
    }
  }
  return adx;
}

export function calculateRollingVWAP(candles: Candle[], period: number = 24): number[] {
  const vwap: number[] = new Array(candles.length).fill(NaN);
  if (candles.length === 0) return vwap;

  for (let i = 0; i < candles.length; i++) {
    const start = Math.max(0, i - period + 1);
    let pv = 0;
    let vol = 0;
    for (let j = start; j <= i; j++) {
      const typical = (candles[j].high + candles[j].low + candles[j].close) / 3;
      pv += typical * candles[j].volume;
      vol += candles[j].volume;
    }
    vwap[i] = vol > 0 ? pv / vol : candles[i].close;
  }
  return vwap;
}

function cleanNum(v: number): number | null {
  return Number.isFinite(v) ? v : null;
}

export function computeIndicatorSeries(candles: Candle[]): IndicatorPoint[] {
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const volumes = candles.map((c) => c.volume);

  const ema9 = ema(closes, 9);
  const ema21 = ema(closes, 21);
  const ema50 = ema(closes, 50);
  const bb = calculateBollingerBands(closes, 20, 2);
  const rsi14 = calculateRSI(closes, 14);
  const macd = calculateMACD(closes, 12, 26, 9);
  const atr14 = calculateATR(highs, lows, closes, 14);
  const vwap = calculateRollingVWAP(candles, 24);
  const avgVol = sma(volumes, 20);

  return candles.map((c, i) => ({
    time: c.time,
    close: c.close,
    ema9: cleanNum(ema9[i]),
    ema21: cleanNum(ema21[i]),
    ema50: cleanNum(ema50[i]),
    sma20: cleanNum(bb.middle[i]),
    bbUpper: cleanNum(bb.upper[i]),
    bbMiddle: cleanNum(bb.middle[i]),
    bbLower: cleanNum(bb.lower[i]),
    rsi14: cleanNum(rsi14[i]),
    macdLine: cleanNum(macd.macdLine[i]),
    macdSignal: cleanNum(macd.signalLine[i]),
    macdHistogram: cleanNum(macd.histogram[i]),
    atr14: cleanNum(atr14[i]),
    vwap: cleanNum(vwap[i]),
    volumeRatio: avgVol[i] > 0 && Number.isFinite(avgVol[i]) ? c.volume / avgVol[i] : 1,
  }));
}

export function getLatestIndicatorSnapshot(candles: Candle[]): IndicatorSnapshot | null {
  if (candles.length < 30) return null;
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const volumes = candles.map((c) => c.volume);
  const last = candles.length - 1;
  const price = closes[last];

  const rsiArr = calculateRSI(closes, 14);
  const macd = calculateMACD(closes, 12, 26, 9);
  const atrArr = calculateATR(highs, lows, closes, 14);
  const bb = calculateBollingerBands(closes, 20, 2);
  const ema9Arr = ema(closes, 9);
  const ema21Arr = ema(closes, 21);
  const ema50Arr = ema(closes, 50);
  const adxArr = calculateADX(highs, lows, closes, 14);
  const stochRsiArr = calculateStochasticRSI(closes, 14, 14);
  const vwapArr = calculateRollingVWAP(candles, 24);
  const avgVolArr = sma(volumes, 20);

  const fallbackAtr = Math.max(price * 0.012, highs[last] - lows[last]);
  const atr14 = Number.isFinite(atrArr[last]) ? atrArr[last] : fallbackAtr;
  const bbUpper = Number.isFinite(bb.upper[last]) ? bb.upper[last] : price * 1.02;
  const bbMiddle = Number.isFinite(bb.middle[last]) ? bb.middle[last] : price;
  const bbLower = Number.isFinite(bb.lower[last]) ? bb.lower[last] : price * 0.98;
  const bbRange = bbUpper - bbLower;

  return {
    price,
    rsi14: Number.isFinite(rsiArr[last]) ? rsiArr[last] : 50,
    macd: Number.isFinite(macd.macdLine[last]) ? macd.macdLine[last] : 0,
    macdSignal: Number.isFinite(macd.signalLine[last]) ? macd.signalLine[last] : 0,
    macdHistogram: Number.isFinite(macd.histogram[last]) ? macd.histogram[last] : 0,
    atr14,
    bbUpper,
    bbMiddle,
    bbLower,
    bbPosition: bbRange > 0 ? Math.max(0, Math.min(1, (price - bbLower) / bbRange)) : 0.5,
    ema9: Number.isFinite(ema9Arr[last]) ? ema9Arr[last] : price,
    ema21: Number.isFinite(ema21Arr[last]) ? ema21Arr[last] : price,
    ema50: Number.isFinite(ema50Arr[last]) ? ema50Arr[last] : price,
    adx14: Number.isFinite(adxArr[last]) ? adxArr[last] : 20,
    stochRsiK: Number.isFinite(stochRsiArr[last]) ? stochRsiArr[last] : 50,
    volumeRatio:
      Number.isFinite(avgVolArr[last]) && avgVolArr[last] > 0
        ? volumes[last] / avgVolArr[last]
        : 1,
    vwap: Number.isFinite(vwapArr[last]) ? vwapArr[last] : price,
  };
}
