import type {
  BacktestMetrics,
  BacktestParams,
  BacktestResult,
  BacktestTrade,
  Candle,
  EquityPoint,
  StrategyId,
  Timeframe,
} from '../types/market';
import {
  calculateADX,
  calculateATR,
  calculateBollingerBands,
  calculateMACD,
  calculateRollingVWAP,
  calculateRSI,
  calculateStochasticRSI,
  ema,
  sma,
} from './indicators';
import { evaluateFactors } from './signals';

export const DEFAULT_BACKTEST_PARAMS: BacktestParams = {
  strategy: 'quant-multifactor',
  initialCapital: 10000,
  positionSizePct: 25,
  feePct: 0.08,
  slippagePct: 0.03,
  tpAtrMultiplier: 2.4,
  slAtrMultiplier: 1.2,
  rsiOversold: 35,
  rsiOverbought: 65,
  fastEmaPeriod: 9,
  slowEmaPeriod: 21,
  allowShorts: true,
  maxHoldingBars: 48,
  minScoreThreshold: 18,
};

export const STRATEGY_META: Record<
  StrategyId,
  { name: string; description: string; defaults: Partial<BacktestParams> }
> = {
  'quant-multifactor': {
    name: 'Quant Multi-Factor',
    description: 'ADX-weighted ensemble of EMA alignment, MACD impulse, RSI/StochRSI, Bollinger bands, and VWAP flow.',
    defaults: { tpAtrMultiplier: 2.4, slAtrMultiplier: 1.2, minScoreThreshold: 18 },
  },
  'ema-cross': {
    name: 'EMA Trend Cross',
    description: 'Captures directional momentum breakouts when fast EMA crosses slow EMA with ATR volatility stops.',
    defaults: { fastEmaPeriod: 9, slowEmaPeriod: 21, tpAtrMultiplier: 3.0, slAtrMultiplier: 1.5 },
  },
  'rsi-reversion': {
    name: 'RSI Mean Reversion',
    description: 'Buys oversold dips and shorts overbought spikes reverting back toward the mean.',
    defaults: { rsiOversold: 35, rsiOverbought: 65, tpAtrMultiplier: 2.0, slAtrMultiplier: 1.2 },
  },
  'bb-breakout': {
    name: 'Bollinger Squeeze Breakout',
    description: 'Enters on decisive close outside Bollinger Bands confirmed by above-average volume.',
    defaults: { tpAtrMultiplier: 2.8, slAtrMultiplier: 1.4 },
  },
};

function getAnnualizationFactor(timeframe: Timeframe): number {
  switch (timeframe) {
    case '1m':
      return 365 * 24 * 60;
    case '5m':
      return 365 * 24 * 12;
    case '15m':
      return 365 * 24 * 4;
    case '1h':
      return 365 * 24;
    case '4h':
      return 365 * 6;
    case '1d':
      return 365;
    default:
      return 365 * 24;
  }
}

function buildReturnHistogram(
  trades: BacktestTrade[]
): Array<{ bucket: string; count: number; isPositive: boolean }> {
  if (trades.length === 0) return [];
  const buckets = [
    { label: '<-4%', min: -Infinity, max: -4, count: 0, isPositive: false },
    { label: '-4% to -2%', min: -4, max: -2, count: 0, isPositive: false },
    { label: '-2% to 0%', min: -2, max: 0, count: 0, isPositive: false },
    { label: '0% to 2%', min: 0, max: 2, count: 0, isPositive: true },
    { label: '2% to 4%', min: 2, max: 4, count: 0, isPositive: true },
    { label: '>4%', min: 4, max: Infinity, count: 0, isPositive: true },
  ];

  for (const t of trades) {
    for (const b of buckets) {
      if (t.returnPct >= b.min && t.returnPct < b.max) {
        b.count += 1;
        break;
      }
    }
  }

  return buckets.map((b) => ({
    bucket: b.label,
    count: b.count,
    isPositive: b.isPositive,
  }));
}

interface OpenPosition {
  direction: 'LONG' | 'SHORT';
  entryIndex: number;
  entryTime: number;
  entryPrice: number;
  quantity: number;
  notional: number;
  entryFee: number;
  takeProfit: number;
  stopLoss: number;
  riskPerUnit: number;
  signalScore: number;
}

export function runBacktest(
  candles: Candle[],
  params: BacktestParams,
  timeframe: Timeframe = '1h'
): BacktestResult {
  const initialCapital = Math.max(100, params.initialCapital || 10000);
  const emptyMetrics: BacktestMetrics = {
    totalReturnPct: 0,
    netPnl: 0,
    finalEquity: initialCapital,
    benchmarkReturnPct: 0,
    alphaPct: 0,
    totalTrades: 0,
    winningTrades: 0,
    losingTrades: 0,
    winRatePct: 0,
    maxDrawdownPct: 0,
    maxDrawdownDollar: 0,
    maxDrawdownDurationBars: 0,
    sharpeRatio: 0,
    sortinoRatio: 0,
    profitFactor: 0,
    expectancyDollar: 0,
    expectancyR: 0,
    avgWinDollar: 0,
    avgLossDollar: 0,
    avgWinPct: 0,
    avgLossPct: 0,
    maxConsecutiveWins: 0,
    maxConsecutiveLosses: 0,
    avgBarsHeld: 0,
    totalFeesPaid: 0,
    exposurePct: 0,
  };

  if (candles.length < 35) {
    return {
      params,
      metrics: emptyMetrics,
      equityCurve: candles.map((c) => ({
        time: c.time,
        equity: initialCapital,
        benchmarkEquity: initialCapital,
        drawdownPct: 0,
      })),
      trades: [],
      returnHistogram: [],
    };
  }

  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const volumes = candles.map((c) => c.volume);

  const fastPeriod = Math.max(2, Math.round(params.fastEmaPeriod));
  const slowPeriod = Math.max(fastPeriod + 1, Math.round(params.slowEmaPeriod));
  const feeRate = Math.max(0, params.feePct) / 100;
  const slipRate = Math.max(0, params.slippagePct) / 100;
  const sizeFraction = Math.min(1, Math.max(0.05, params.positionSizePct / 100));

  const rsiArr = calculateRSI(closes, 14);
  const macd = calculateMACD(closes, 12, 26, 9);
  const atrArr = calculateATR(highs, lows, closes, 14);
  const bb = calculateBollingerBands(closes, 20, 2);
  const ema9Arr = ema(closes, 9);
  const ema21Arr = ema(closes, 21);
  const ema50Arr = ema(closes, 50);
  const fastEmaArr = ema(closes, fastPeriod);
  const slowEmaArr = ema(closes, slowPeriod);
  const adxArr = calculateADX(highs, lows, closes, 14);
  const stochRsiArr = calculateStochasticRSI(closes, 14, 14);
  const vwapArr = calculateRollingVWAP(candles, 24);
  const avgVolArr = sma(volumes, 20);

  const warmup = Math.min(Math.max(28, slowPeriod + 2), Math.floor(candles.length * 0.25));
  const benchmarkBase = candles[warmup].close || candles[0].close;

  let cash = initialCapital;
  let peakEquity = initialCapital;
  let maxDrawdownDollar = 0;
  let maxDrawdownPct = 0;
  let currentDdDuration = 0;
  let maxDdDuration = 0;
  let barsInPosition = 0;
  let totalFeesPaid = 0;

  let openPos: OpenPosition | null = null;
  const trades: BacktestTrade[] = [];
  const equityCurve: EquityPoint[] = [];
  const periodReturns: number[] = [];
  let prevEquity = initialCapital;

  const closePosition = (
    pos: OpenPosition,
    rawExitPrice: number,
    exitTime: number,
    exitIndex: number,
    reason: BacktestTrade['exitReason']
  ) => {
    const slippedExit =
      pos.direction === 'LONG' ? rawExitPrice * (1 - slipRate) : rawExitPrice * (1 + slipRate);
    const exitNotional = slippedExit * pos.quantity;
    const exitFee = exitNotional * feeRate;

    const grossPnl =
      pos.direction === 'LONG'
        ? (slippedExit - pos.entryPrice) * pos.quantity
        : (pos.entryPrice - slippedExit) * pos.quantity;
    const fees = pos.entryFee + exitFee;
    const netPnl = grossPnl - fees;
    const returnPct = pos.notional > 0 ? (netPnl / pos.notional) * 100 : 0;
    const initialRiskDollar = Math.max(pos.riskPerUnit * pos.quantity, 0.0001);
    const rMultiple = netPnl / initialRiskDollar;

    cash += grossPnl - exitFee;
    totalFeesPaid += exitFee;

    trades.push({
      id: trades.length + 1,
      direction: pos.direction,
      entryTime: pos.entryTime,
      exitTime,
      entryPrice: pos.entryPrice,
      exitPrice: slippedExit,
      quantity: pos.quantity,
      notional: pos.notional,
      grossPnl,
      fees,
      netPnl,
      returnPct,
      rMultiple,
      barsHeld: Math.max(1, exitIndex - pos.entryIndex),
      exitReason: reason,
      signalScore: pos.signalScore,
    });

    openPos = null;
    return returnPct;
  };

  for (let i = warmup; i < candles.length; i++) {
    const c = candles[i];
    const atr = Number.isFinite(atrArr[i]) && atrArr[i] > 0 ? atrArr[i] : c.close * 0.015;
    let tradeReturnAtBar: number | undefined;

    // 1. Check exits on open position first (conservative SL before TP on same bar)
    if (openPos) {
      barsInPosition += 1;
      const heldBars = i - openPos.entryIndex;
      if (openPos.direction === 'LONG') {
        if (c.low <= openPos.stopLoss) {
          tradeReturnAtBar = closePosition(openPos, openPos.stopLoss, c.time, i, 'SL');
        } else if (c.high >= openPos.takeProfit) {
          tradeReturnAtBar = closePosition(openPos, openPos.takeProfit, c.time, i, 'TP');
        } else if (heldBars >= params.maxHoldingBars) {
          tradeReturnAtBar = closePosition(openPos, c.close, c.time, i, 'TIME');
        }
      } else {
        if (c.high >= openPos.stopLoss) {
          tradeReturnAtBar = closePosition(openPos, openPos.stopLoss, c.time, i, 'SL');
        } else if (c.low <= openPos.takeProfit) {
          tradeReturnAtBar = closePosition(openPos, openPos.takeProfit, c.time, i, 'TP');
        } else if (heldBars >= params.maxHoldingBars) {
          tradeReturnAtBar = closePosition(openPos, c.close, c.time, i, 'TIME');
        }
      }
    }

    // 2. Evaluate signal for entry or reversal
    let desired: 'LONG' | 'SHORT' | null = null;
    let signalScore = 0;

    if (params.strategy === 'quant-multifactor') {
      const bbU = Number.isFinite(bb.upper[i]) ? bb.upper[i] : c.close * 1.02;
      const bbM = Number.isFinite(bb.middle[i]) ? bb.middle[i] : c.close;
      const bbL = Number.isFinite(bb.lower[i]) ? bb.lower[i] : c.close * 0.98;
      const range = bbU - bbL;
      const { compositeScore } = evaluateFactors({
        price: c.close,
        rsi14: Number.isFinite(rsiArr[i]) ? rsiArr[i] : 50,
        macd: Number.isFinite(macd.macdLine[i]) ? macd.macdLine[i] : 0,
        macdSignal: Number.isFinite(macd.signalLine[i]) ? macd.signalLine[i] : 0,
        macdHistogram: Number.isFinite(macd.histogram[i]) ? macd.histogram[i] : 0,
        atr14: atr,
        bbUpper: bbU,
        bbMiddle: bbM,
        bbLower: bbL,
        bbPosition: range > 0 ? Math.max(0, Math.min(1, (c.close - bbL) / range)) : 0.5,
        ema9: Number.isFinite(ema9Arr[i]) ? ema9Arr[i] : c.close,
        ema21: Number.isFinite(ema21Arr[i]) ? ema21Arr[i] : c.close,
        ema50: Number.isFinite(ema50Arr[i]) ? ema50Arr[i] : c.close,
        adx14: Number.isFinite(adxArr[i]) ? adxArr[i] : 20,
        stochRsiK: Number.isFinite(stochRsiArr[i]) ? stochRsiArr[i] : 50,
        volumeRatio:
          Number.isFinite(avgVolArr[i]) && avgVolArr[i] > 0 ? volumes[i] / avgVolArr[i] : 1,
        vwap: Number.isFinite(vwapArr[i]) ? vwapArr[i] : c.close,
      });
      signalScore = Math.round(compositeScore);
      if (compositeScore >= params.minScoreThreshold) desired = 'LONG';
      else if (compositeScore <= -params.minScoreThreshold) desired = 'SHORT';
    } else if (params.strategy === 'ema-cross') {
      const fNow = fastEmaArr[i];
      const sNow = slowEmaArr[i];
      const fPrev = fastEmaArr[i - 1];
      const sPrev = slowEmaArr[i - 1];
      if (
        Number.isFinite(fNow) &&
        Number.isFinite(sNow) &&
        Number.isFinite(fPrev) &&
        Number.isFinite(sPrev)
      ) {
        if (fPrev <= sPrev && fNow > sNow) {
          desired = 'LONG';
          signalScore = 70;
        } else if (fPrev >= sPrev && fNow < sNow) {
          desired = 'SHORT';
          signalScore = -70;
        }
      }
    } else if (params.strategy === 'rsi-reversion') {
      const rNow = rsiArr[i];
      const rPrev = rsiArr[i - 1];
      if (Number.isFinite(rNow) && Number.isFinite(rPrev)) {
        if (rPrev <= params.rsiOversold && rNow > params.rsiOversold) {
          desired = 'LONG';
          signalScore = Math.round(100 - rNow);
        } else if (rPrev >= params.rsiOverbought && rNow < params.rsiOverbought) {
          desired = 'SHORT';
          signalScore = -Math.round(rNow);
        }
      }
    } else if (params.strategy === 'bb-breakout') {
      const bbU = bb.upper[i];
      const bbL = bb.lower[i];
      const volOk =
        !Number.isFinite(avgVolArr[i]) || avgVolArr[i] === 0 || c.volume >= avgVolArr[i] * 0.9;
      if (Number.isFinite(bbU) && Number.isFinite(bbL) && volOk) {
        if (c.close > bbU && closes[i - 1] <= bb.upper[i - 1]) {
          desired = 'LONG';
          signalScore = 75;
        } else if (c.close < bbL && closes[i - 1] >= bb.lower[i - 1]) {
          desired = 'SHORT';
          signalScore = -75;
        }
      }
    }

    // Reversal exit if opposing signal triggers
    if (openPos && desired && desired !== openPos.direction) {
      tradeReturnAtBar = closePosition(openPos, c.close, c.time, i, 'SIGNAL');
    }

    // Enter new position if flat and not the very last bar
    if (!openPos && desired && i < candles.length - 1 && cash > 10) {
      if (desired === 'LONG' || (desired === 'SHORT' && params.allowShorts)) {
        const entryPrice = desired === 'LONG' ? c.close * (1 + slipRate) : c.close * (1 - slipRate);
        const notional = cash * sizeFraction;
        const entryFee = notional * feeRate;
        const quantity = Math.max(0, (notional - entryFee) / entryPrice);
        if (quantity > 0) {
          const slDist = Math.max(atr * params.slAtrMultiplier, entryPrice * 0.004);
          const tpDist = Math.max(atr * params.tpAtrMultiplier, entryPrice * 0.008);
          cash -= entryFee;
          totalFeesPaid += entryFee;

          openPos = {
            direction: desired,
            entryIndex: i,
            entryTime: c.time,
            entryPrice,
            quantity,
            notional,
            entryFee,
            stopLoss: desired === 'LONG' ? entryPrice - slDist : entryPrice + slDist,
            takeProfit: desired === 'LONG' ? entryPrice + tpDist : entryPrice - tpDist,
            riskPerUnit: slDist,
            signalScore,
          };
        }
      }
    }

    // Close remaining position at final bar for clean accounting
    if (i === candles.length - 1 && openPos) {
      tradeReturnAtBar = closePosition(openPos, c.close, c.time, i, 'EOD');
    }

    // Mark-to-market equity
    const unrealized = openPos
      ? openPos.direction === 'LONG'
        ? (c.close - openPos.entryPrice) * openPos.quantity
        : (openPos.entryPrice - c.close) * openPos.quantity
      : 0;
    const equity = cash + unrealized;
    const benchmarkEquity = initialCapital * (c.close / benchmarkBase);

    if (equity >= peakEquity) {
      peakEquity = equity;
      currentDdDuration = 0;
    } else {
      currentDdDuration += 1;
      if (currentDdDuration > maxDdDuration) maxDdDuration = currentDdDuration;
    }

    const ddDollar = peakEquity - equity;
    const ddPct = peakEquity > 0 ? (ddDollar / peakEquity) * 100 : 0;
    if (ddDollar > maxDrawdownDollar) maxDrawdownDollar = ddDollar;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    if (prevEquity > 0) {
      periodReturns.push((equity - prevEquity) / prevEquity);
    }
    prevEquity = equity;

    equityCurve.push({
      time: c.time,
      equity: Number(equity.toFixed(2)),
      benchmarkEquity: Number(benchmarkEquity.toFixed(2)),
      drawdownPct: Number((-ddPct).toFixed(2)),
      ...(tradeReturnAtBar !== undefined ? { tradeReturnPct: Number(tradeReturnAtBar.toFixed(2)) } : {}),
    });
  }

  // Compute summary metrics
  const finalEquity = equityCurve[equityCurve.length - 1]?.equity ?? initialCapital;
  const netPnl = finalEquity - initialCapital;
  const totalReturnPct = (netPnl / initialCapital) * 100;
  const finalBench = equityCurve[equityCurve.length - 1]?.benchmarkEquity ?? initialCapital;
  const benchmarkReturnPct = ((finalBench - initialCapital) / initialCapital) * 100;
  const alphaPct = totalReturnPct - benchmarkReturnPct;

  const wins = trades.filter((t) => t.netPnl > 0);
  const losses = trades.filter((t) => t.netPnl <= 0);
  const winRatePct = trades.length > 0 ? (wins.length / trades.length) * 100 : 0;

  const grossProfit = wins.reduce((s, t) => s + t.netPnl, 0);
  const grossLossAbs = Math.abs(losses.reduce((s, t) => s + t.netPnl, 0));
  const profitFactor =
    grossLossAbs > 0 ? grossProfit / grossLossAbs : grossProfit > 0 ? 99.9 : 0;

  const avgWinDollar = wins.length > 0 ? grossProfit / wins.length : 0;
  const avgLossDollar = losses.length > 0 ? -grossLossAbs / losses.length : 0;
  const avgWinPct = wins.length > 0 ? wins.reduce((s, t) => s + t.returnPct, 0) / wins.length : 0;
  const avgLossPct =
    losses.length > 0 ? losses.reduce((s, t) => s + t.returnPct, 0) / losses.length : 0;

  const expectancyDollar =
    trades.length > 0 ? trades.reduce((s, t) => s + t.netPnl, 0) / trades.length : 0;
  const expectancyR =
    trades.length > 0 ? trades.reduce((s, t) => s + t.rMultiple, 0) / trades.length : 0;

  let maxConsecWins = 0;
  let maxConsecLosses = 0;
  let curW = 0;
  let curL = 0;
  for (const t of trades) {
    if (t.netPnl > 0) {
      curW += 1;
      curL = 0;
      if (curW > maxConsecWins) maxConsecWins = curW;
    } else {
      curL += 1;
      curW = 0;
      if (curL > maxConsecLosses) maxConsecLosses = curL;
    }
  }

  // Annualized Sharpe & Sortino
  const annFactor = getAnnualizationFactor(timeframe);
  let sharpeRatio = 0;
  let sortinoRatio = 0;
  if (periodReturns.length > 2) {
    const mean = periodReturns.reduce((s, r) => s + r, 0) / periodReturns.length;
    const variance =
      periodReturns.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / periodReturns.length;
    const std = Math.sqrt(variance);
    if (std > 1e-12) {
      sharpeRatio = (mean / std) * Math.sqrt(annFactor);
    }
    const downReturns = periodReturns.filter((r) => r < 0);
    if (downReturns.length > 0) {
      const downVar = downReturns.reduce((s, r) => s + r * r, 0) / periodReturns.length;
      const downStd = Math.sqrt(downVar);
      if (downStd > 1e-12) {
        sortinoRatio = (mean / downStd) * Math.sqrt(annFactor);
      }
    }
  }

  const avgBarsHeld =
    trades.length > 0 ? trades.reduce((s, t) => s + t.barsHeld, 0) / trades.length : 0;
  const evalBars = Math.max(1, candles.length - warmup);
  const exposurePct = Math.min(100, (barsInPosition / evalBars) * 100);

  return {
    params,
    metrics: {
      totalReturnPct,
      netPnl,
      finalEquity,
      benchmarkReturnPct,
      alphaPct,
      totalTrades: trades.length,
      winningTrades: wins.length,
      losingTrades: losses.length,
      winRatePct,
      maxDrawdownPct,
      maxDrawdownDollar,
      maxDrawdownDurationBars: maxDdDuration,
      sharpeRatio: Number(Math.max(-20, Math.min(20, sharpeRatio)).toFixed(2)),
      sortinoRatio: Number(Math.max(-20, Math.min(20, sortinoRatio)).toFixed(2)),
      profitFactor: Number(Math.min(99.9, profitFactor).toFixed(2)),
      expectancyDollar,
      expectancyR: Number(expectancyR.toFixed(2)),
      avgWinDollar,
      avgLossDollar,
      avgWinPct,
      avgLossPct,
      maxConsecutiveWins: maxConsecWins,
      maxConsecutiveLosses: maxConsecLosses,
      avgBarsHeld: Number(avgBarsHeld.toFixed(1)),
      totalFeesPaid,
      exposurePct,
    },
    equityCurve,
    trades,
    returnHistogram: buildReturnHistogram(trades),
  };
}
