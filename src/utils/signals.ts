import type {
  Candle,
  DataSource,
  IndicatorSnapshot,
  QuantSignal,
  SignalDirection,
  SignalFactor,
  Timeframe,
} from '../types/market';
import { getLatestIndicatorSnapshot } from './indicators';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function evaluateFactors(ind: IndicatorSnapshot): {
  factors: SignalFactor[];
  compositeScore: number;
} {
  // 1. Trend factor (EMA 9 / 21 / 50 alignment)
  const fastSpreadPct = ind.ema21 > 0 ? ((ind.ema9 - ind.ema21) / ind.ema21) * 100 : 0;
  const macroSpreadPct = ind.ema50 > 0 ? ((ind.price - ind.ema50) / ind.ema50) * 100 : 0;
  const trendScore = clamp(fastSpreadPct * 42 + macroSpreadPct * 18, -100, 100);
  const trendBias: SignalDirection =
    trendScore > 15 ? 'BUY' : trendScore < -15 ? 'SELL' : 'NEUTRAL';

  // 2. Momentum factor (MACD histogram & line crossover)
  const normHist = ind.atr14 > 0 ? (ind.macdHistogram / ind.atr14) * 140 : 0;
  const normMacd = ind.atr14 > 0 ? ((ind.macd - ind.macdSignal) / ind.atr14) * 90 : 0;
  const momentumScore = clamp(normHist * 0.65 + normMacd * 0.35, -100, 100);
  const momentumBias: SignalDirection =
    momentumScore > 15 ? 'BUY' : momentumScore < -15 ? 'SELL' : 'NEUTRAL';

  // 3. Mean Reversion (RSI 14 + StochRSI)
  let rsiScore = 0;
  if (ind.rsi14 <= 30) {
    rsiScore = clamp((35 - ind.rsi14) * 4.5, 25, 100);
  } else if (ind.rsi14 >= 70) {
    rsiScore = clamp((65 - ind.rsi14) * 4.5, -100, -25);
  } else if (ind.rsi14 < 50) {
    rsiScore = (50 - ind.rsi14) * 1.1; // gentle bullish reversion tilt below midline
  } else {
    rsiScore = (50 - ind.rsi14) * 1.1;
  }
  const stochScore = clamp((50 - ind.stochRsiK) * 0.8, -50, 50);
  const reversionScore = clamp(rsiScore * 0.7 + stochScore * 0.3, -100, 100);
  const reversionBias: SignalDirection =
    reversionScore > 15 ? 'BUY' : reversionScore < -15 ? 'SELL' : 'NEUTRAL';

  // 4. Volatility & Band Position (Bollinger Bands)
  const bbCenterOffset = (0.5 - ind.bbPosition) * 2; // +1 at lower band, -1 at upper band
  const bbScore = clamp(bbCenterOffset * 85, -100, 100);
  const bbBias: SignalDirection = bbScore > 18 ? 'BUY' : bbScore < -18 ? 'SELL' : 'NEUTRAL';

  // 5. Institutional Flow (Price vs Rolling VWAP & Volume Confirmation)
  const vwapDeltaPct = ind.vwap > 0 ? ((ind.price - ind.vwap) / ind.vwap) * 100 : 0;
  const volBoost = clamp(ind.volumeRatio, 0.5, 2.2);
  const flowScore = clamp(vwapDeltaPct * 28 * volBoost, -100, 100);
  const flowBias: SignalDirection = flowScore > 15 ? 'BUY' : flowScore < -15 ? 'SELL' : 'NEUTRAL';

  // ADX regime weighting: strong trend favors Trend/MACD; ranging favors RSI/BB
  const trendStrength = clamp((ind.adx14 - 15) / 25, 0, 1);
  const weights = {
    trend: 0.22 + trendStrength * 0.14,
    momentum: 0.22 + trendStrength * 0.08,
    reversion: 0.24 - trendStrength * 0.12,
    bb: 0.18 - trendStrength * 0.1,
    flow: 0.14,
  };

  const compositeScore = clamp(
    trendScore * weights.trend +
      momentumScore * weights.momentum +
      reversionScore * weights.reversion +
      bbScore * weights.bb +
      flowScore * weights.flow,
    -100,
    100
  );

  const factors: SignalFactor[] = [
    {
      name: 'EMA Alignment',
      reading: `9/21 ${fastSpreadPct >= 0 ? '+' : ''}${fastSpreadPct.toFixed(2)}%`,
      bias: trendBias,
      score: Math.round(trendScore),
      weight: Math.round(weights.trend * 100),
    },
    {
      name: 'MACD Impulse',
      reading: ind.macdHistogram >= 0 ? `Hist +${ind.macdHistogram.toFixed(2)}` : `Hist ${ind.macdHistogram.toFixed(2)}`,
      bias: momentumBias,
      score: Math.round(momentumScore),
      weight: Math.round(weights.momentum * 100),
    },
    {
      name: 'RSI / StochRSI',
      reading: `RSI ${ind.rsi14.toFixed(1)} · S ${ind.stochRsiK.toFixed(0)}`,
      bias: reversionBias,
      score: Math.round(reversionScore),
      weight: Math.round(weights.reversion * 100),
    },
    {
      name: 'Bollinger Position',
      reading: `${Math.round(ind.bbPosition * 100)}% band`,
      bias: bbBias,
      score: Math.round(bbScore),
      weight: Math.round(weights.bb * 100),
    },
    {
      name: 'VWAP Flow',
      reading: `${vwapDeltaPct >= 0 ? '+' : ''}${vwapDeltaPct.toFixed(2)}% · ${ind.volumeRatio.toFixed(1)}x vol`,
      bias: flowBias,
      score: Math.round(flowScore),
      weight: Math.round(weights.flow * 100),
    },
  ];

  return { factors, compositeScore };
}

export function generateQuantSignal(
  symbol: string,
  timeframe: Timeframe,
  candles: Candle[],
  source: DataSource = 'binance-ws',
  options?: { tpAtrMultiplier?: number; slAtrMultiplier?: number; threshold?: number }
): QuantSignal | null {
  const indicators = getLatestIndicatorSnapshot(candles);
  if (!indicators) return null;

  const tpMult = options?.tpAtrMultiplier ?? 2.4;
  const slMult = options?.slAtrMultiplier ?? 1.2;
  const threshold = options?.threshold ?? 18;

  const { factors, compositeScore } = evaluateFactors(indicators);
  const roundedScore = Math.round(compositeScore);

  const direction: SignalDirection =
    roundedScore >= threshold ? 'BUY' : roundedScore <= -threshold ? 'SELL' : 'NEUTRAL';

  const confidence = Math.round(clamp(48 + Math.abs(compositeScore) * 0.5, 45, 97));
  const entry = indicators.price;
  const atr = Math.max(indicators.atr14, entry * 0.0025);

  const isShort = direction === 'SELL';
  const takeProfit = isShort ? entry - atr * tpMult : entry + atr * tpMult;
  const stopLoss = isShort ? entry + atr * slMult : entry - atr * slMult;
  const riskReward = slMult > 0 ? Number((tpMult / slMult).toFixed(2)) : 2;

  const regime = indicators.adx14 >= 25 ? 'trending' : 'range-bound';
  const strongestFactor = [...factors].sort((a, b) => Math.abs(b.score) - Math.abs(a.score))[0];

  const rationale =
    direction === 'BUY'
      ? `Bullish confluence (${roundedScore}/100) in a ${regime} regime (ADX ${indicators.adx14.toFixed(1)}). Lead driver: ${strongestFactor.name} (${strongestFactor.reading}). Volatility targets sized from ATR.`
      : direction === 'SELL'
        ? `Bearish confluence (${roundedScore}/100) in a ${regime} regime (ADX ${indicators.adx14.toFixed(1)}). Lead driver: ${strongestFactor.name} (${strongestFactor.reading}). Protective stop above ATR band.`
        : `Mixed quantitative readings (${roundedScore}/100) in a ${regime} market (ADX ${indicators.adx14.toFixed(1)}). Waiting for decisive breakout past ±${threshold} conviction threshold.`;

  return {
    id: `${symbol}-${timeframe}-${candles[candles.length - 1].time}-${direction}`,
    symbol,
    timeframe,
    direction,
    score: roundedScore,
    confidence,
    entry,
    takeProfit,
    stopLoss,
    riskReward,
    rationale,
    factors,
    indicators,
    timestamp: candles[candles.length - 1].time,
    source,
  };
}
