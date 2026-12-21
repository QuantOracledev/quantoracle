import Link from 'next/link';
import { CalculatorShell } from '@/components/CalculatorShell';
import { Faq } from '@/components/FAQ';
import { callQuantOracle } from '@/lib/api';
import { buildMetadata, calculatorJsonLd, faqJsonLd } from '@/lib/seo';
import { faqs } from './faqs';

export const metadata = buildMetadata({
  path: '/position-size-calculator',
  title: 'Position Size Calculator for Crypto, Stocks & Forex',
  description:
    'Enter account size, risk % and stop-loss to get your trade size in coins, shares or forex units. Handles fractions like 0.0667 BTC. Free, no signup.',
  keywords: [
    'position size calculator',
    'crypto position size calculator',
    'risk per trade',
    'share calculator',
    'trading position size',
    'stop loss calculator',
  ],
});

interface PositionResult {
  shares: number;
  value: number;
  risk: number;
  pct_account: number;
  risk_per_share: number;
  max_loss: number;
  target_2r: number;
  ms: number;
}

interface Inputs {
  account_size: number;
  risk_per_trade: number;
  entry_price: number;
  stop_loss: number;
}

const DEFAULTS: Inputs = {
  account_size: 100000,
  risk_per_trade: 0.02,
  entry_price: 50,
  stop_loss: 48,
};

function parseInputs(sp: Record<string, string | string[] | undefined>): Inputs {
  const num = (v: string | string[] | undefined, fallback: number) => {
    if (v === undefined) return fallback;
    const s = Array.isArray(v) ? v[0] : v;
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    account_size: num(sp.account_size, DEFAULTS.account_size),
    risk_per_trade: num(sp.risk_per_trade, DEFAULTS.risk_per_trade),
    entry_price: num(sp.entry_price, DEFAULTS.entry_price),
    stop_loss: num(sp.stop_loss, DEFAULTS.stop_loss),
  };
}

async function priceSize(inputs: Inputs): Promise<PositionResult | null> {
  try {
    return await callQuantOracle<PositionResult>('/v1/risk/position-size', { ...inputs });
  } catch {
    return null;
  }
}

// The endpoint rounds down to whole shares, which turns most BTC and ETH sizes
// into 0 or 1, and rounds prices to cents, which hides forex-sized moves. Take
// the dollar risk from the API and keep full precision for everything else.
function sizeTrade(inputs: Inputs, result: PositionResult) {
  const riskPerUnit = Math.abs(inputs.entry_price - inputs.stop_loss);
  const units = result.risk / riskPerUnit;
  const wholeUnits = Math.floor(units * (1 + 1e-9)); // absorb float noise, e.g. 19999.9999999
  const value = units * inputs.entry_price;
  const target2r = inputs.entry_price + 2 * (inputs.entry_price - inputs.stop_loss);
  return {
    riskPerUnit,
    units,
    wholeUnits,
    isWhole: Math.abs(units - Math.round(units)) < 1e-6 * Math.max(1, units),
    value,
    accountMultiple: value / inputs.account_size,
    // A short with a very wide stop can put 2R below zero, which cannot trade.
    target2r: target2r > 0 ? target2r : null,
  };
}

const fmtUnits = (n: number) =>
  n >= 1
    ? n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 2 : 4 })
    : n.toLocaleString('en-US', { maximumSignificantDigits: 4 });

const fmtPrice = (n: number) =>
  n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: n >= 1000 ? 2 : n >= 1 ? 5 : 8,
  });

const fmtUsd = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default async function PositionSizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const inputs = parseInputs(sp);
  const result = await priceSize(inputs);

  const jsonLd = [
    calculatorJsonLd({
      name: 'Position Size Calculator',
      description:
        'Free position-size calculator for crypto, stocks, and forex. Sizes each trade from account size, risk per trade, and stop-loss distance, including fractional coins.',
      url: 'https://quantoracle.dev/position-size-calculator',
    }),
    faqJsonLd(faqs.map((f) => ({ question: f.question, answer: f.plainAnswer }))),
  ];

  return (
    <CalculatorShell
      slug="position-size-calculator"
      title="Position Size Calculator"
      subtitle="Find how many coins, shares, or forex units to trade so that hitting your stop-loss costs only the percentage you chose. Works for longs and shorts."
      inputs={<InputsCard inputs={inputs} />}
      results={result ? <ResultsCard inputs={inputs} result={result} /> : <ErrorCard />}
      interpretation={result && <Interpretation inputs={inputs} result={result} />}
      faq={<Faq items={faqs} />}
      jsonLd={jsonLd}
      longform={<Longform />}
    />
  );
}

function InputsCard({ inputs }: { inputs: Inputs }) {
  return (
    <form method="GET" className="card">
      <h2 className="text-lg font-semibold mb-4">Inputs</h2>
      <div className="space-y-4">
        <Field
          name="account_size"
          label="Account size ($)"
          value={inputs.account_size}
          step="any"
          min="1"
        />
        <Field
          name="risk_per_trade"
          label="Risk per trade (fraction)"
          value={inputs.risk_per_trade}
          step="any"
          min="0.0001"
          max="0.5"
          hint="0.02 = 2% of account, the standard retail rule"
        />
        <Field
          name="entry_price"
          label="Entry price ($)"
          value={inputs.entry_price}
          step="any"
          min="0.0001"
        />
        <Field
          name="stop_loss"
          label="Stop-loss price ($)"
          value={inputs.stop_loss}
          step="any"
          min="0.0001"
          hint="Above entry for shorts, below for longs"
        />
      </div>
      <button type="submit" className="btn-primary w-full mt-5">
        Calculate
      </button>
      <p className="mt-3 text-xs text-slate-500">
        Calls the deterministic <code className="text-slate-300">/v1/risk/position-size</code>{' '}
        endpoint server-side.
      </p>
    </form>
  );
}

function Field({
  name,
  label,
  value,
  step,
  min,
  max,
  hint,
}: {
  name: string;
  label: string;
  value: number;
  step: string;
  min?: string;
  max?: string;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <input
        type="number"
        name={name}
        defaultValue={value}
        step={step}
        min={min}
        max={max}
        required
        className="field-input"
      />
      {hint && <span className="text-xs text-slate-500 mt-1 block">{hint}</span>}
    </label>
  );
}

function ResultsCard({ inputs, result }: { inputs: Inputs; result: PositionResult }) {
  const direction = inputs.entry_price > inputs.stop_loss ? 'long' : 'short';
  const trade = sizeTrade(inputs, result);
  const overAccount = trade.accountMultiple > 1;
  return (
    <div className="card">
      <div className="flex items-baseline justify-between mb-4 gap-3 flex-wrap">
        <h2 className="text-lg font-semibold">Results</h2>
        <span className="text-xs text-slate-500">
          {direction} · ${inputs.account_size.toLocaleString()} account ·{' '}
          {(inputs.risk_per_trade * 100).toFixed(2)}% risk · ${inputs.entry_price} entry · $
          {inputs.stop_loss} stop
        </span>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6">
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">Position size</div>
          <div className="stat-num">{fmtUnits(trade.units)} units</div>
          <div className="text-xs text-slate-500 mt-1">
            coins, shares, or currency units
            {!trade.isWhole && trade.wholeUnits > 0 && (
              <> · whole shares only: {trade.wholeUnits.toLocaleString('en-US')}</>
            )}
          </div>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">Max loss at stop</div>
          <div className="font-mono text-xl tabular-nums text-chart-loss">
            -${fmtUsd(result.risk)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {(inputs.risk_per_trade * 100).toFixed(2)}% of account
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Stat label="Risk per unit" value={`$${fmtPrice(trade.riskPerUnit)}`} />
        <Stat
          label="2R target price"
          value={trade.target2r === null ? 'N/A' : `$${fmtPrice(trade.target2r)}`}
        />
        <Stat
          label="Position value"
          value={`$${fmtUsd(trade.value)} (${(trade.accountMultiple * 100).toFixed(1)}% of account)`}
        />
      </div>

      {overAccount && (
        <div className="mt-4 p-3 rounded-md bg-chart-loss/10 border border-chart-loss/30">
          <div className="text-xs uppercase tracking-wide text-chart-loss mb-1">Warning</div>
          <div className="text-sm text-slate-200">
            This position (${fmtUsd(trade.value)}) is {trade.accountMultiple.toFixed(1)}× your
            account, so you could only open it with leverage. To avoid that, widen your stop-loss,
            lower your risk per trade, or pass on the trade.
          </div>
        </div>
      )}

      <div className="mt-2 text-xs text-slate-500">Computed in {result.ms.toFixed(0)} ms.</div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-ink-800/40 rounded-md p-3">
      <div className="text-[11px] uppercase tracking-wide text-slate-500 mb-0.5">{label}</div>
      <div className="font-mono text-sm tabular-nums text-slate-100">{value}</div>
    </div>
  );
}

function ErrorCard() {
  return (
    <div className="card border-chart-loss/30">
      <h2 className="text-lg font-semibold mb-2 text-chart-loss">Calculation failed</h2>
      <p className="text-sm text-slate-300">
        Check that all values are positive and that the entry price differs from the stop-loss
        price.
      </p>
    </div>
  );
}

function Interpretation({ inputs, result }: { inputs: Inputs; result: PositionResult }) {
  const direction = inputs.entry_price > inputs.stop_loss ? 'long' : 'short';
  const stopPct = (Math.abs(inputs.entry_price - inputs.stop_loss) / inputs.entry_price) * 100;
  const trade = sizeTrade(inputs, result);
  return (
    <p>
      For a {direction} entry at <strong>${inputs.entry_price}</strong> with a stop at{' '}
      <strong>${inputs.stop_loss}</strong> ({stopPct.toFixed(2)}% from entry), risking{' '}
      <strong>{(inputs.risk_per_trade * 100).toFixed(2)}%</strong> of a $
      {inputs.account_size.toLocaleString()} account, your position size is{' '}
      <strong>{fmtUnits(trade.units)} units</strong> worth ${fmtUsd(trade.value)}. If the stop is
      hit you lose about <strong>${fmtUsd(result.risk)}</strong>, before fees and slippage.
      {trade.target2r !== null && (
        <>
          {' '}
          If the price reaches your 2R target at ${fmtPrice(trade.target2r)}, you gain twice what
          you risked.
        </>
      )}
    </p>
  );
}

function Longform() {
  return (
    <div>
      <h2>How to size a crypto position: worked example</h2>
      <p>
        You have a $10,000 account and want to risk 1%, or $100, on a Bitcoin long. You plan to
        enter at $60,000 with a stop-loss at $58,500.
      </p>
      <ol className="list-decimal list-inside space-y-1 text-sm mb-4">
        <li>Distance to the stop: $60,000 − $58,500 = $1,500 per BTC, or 2.5%.</li>
        <li>Position size: $100 ÷ $1,500 = 0.0667 BTC.</li>
        <li>Position value: 0.0667 BTC at $60,000 is $4,000, or 40% of the account.</li>
      </ol>
      <p>
        If the stop is hit you lose about $100, plus fees and slippage.{' '}
        <Link
          href="/position-size-calculator?account_size=10000&risk_per_trade=0.01&entry_price=60000&stop_loss=58500"
          rel="nofollow"
        >
          Load this example
        </Link>
        .
      </p>

      <h3>Does leverage change the position size?</h3>
      <p>
        No. Leverage only changes how much margin you put up. The $4,000 position above needs
        $4,000 with no leverage, $800 at 5×, or $400 at 10×, and hitting the stop costs $100 in
        every case.
      </p>
      <p>
        What leverage does change is your liquidation price. With isolated margin and a 0.5%
        maintenance rate, a 10× long is liquidated about 9.5% below entry, so the 2.5% stop triggers
        first. At 50× it is liquidated about 1.5% below entry, before the stop is reached. Check
        yours with the{' '}
        <Link href="/crypto-liquidation-calculator">crypto liquidation calculator</Link>.
      </p>

      <h3>Forex position size in MT4 and MT5 lots</h3>
      <p>
        The math is the same, then you convert units to lots. On EUR/USD with a $10,000 account, 1%
        risk, entry at 1.1000 and stop at 1.0950 (50 pips): $100 ÷ 0.0050 = 20,000 units. One
        standard lot is 100,000 units, so that is 0.20 lots, the number you type into the MT4 or MT5
        volume box.
      </p>
      <p>
        This works directly when the pair is quoted in your account currency, such as EUR/USD or
        GBP/USD in a dollar account. For pairs like USD/JPY, convert your dollar risk into the
        second currency first. This is a web calculator, not an MT4 or MT5 plug-in.
      </p>

      <h2>The fixed-fractional rule</h2>
      <p>
        Position sizing is the discipline that separates traders who survive losing streaks from
        traders who do not. The simplest sustainable rule is{' '}
        <em>fixed-fractional risk per trade</em>: pick a small percentage of your account that you
        are willing to lose on any single trade — typically 1-2% — and let your stop-loss distance
        determine how many shares to buy.
      </p>
      <p>
        With 2% per trade, a streak of 10 consecutive losses leaves you down about 18%. With 5%,
        the same streak draws you down 40%. With 10%, 65%. The math is unforgiving on the high end:
        per-trade risk and drawdown grow geometrically, not linearly.
      </p>

      <h3>Why this rule beats the alternatives</h3>
      <p>
        New traders often size by gut, by &quot;buy a round lot,&quot; or by &quot;use all
        available margin.&quot; All three guarantee that your worst trade roughly equals your
        biggest position, which means a single fat-finger or a single fast-market gap can take out
        your account. Fixed-fractional sizing decouples the size of any single bet from the size of
        the worst possible outcome.
      </p>

      <h3>Tightening or loosening the stop</h3>
      <p>
        Notice how the stop distance interacts with the position size. If you cut your stop in
        half, you can buy twice as many shares for the same dollar risk — but you double your
        chances of getting stopped out by routine noise. If you widen the stop, you buy fewer
        shares but tolerate more wiggle. The right stop comes from the trade thesis (volatility,
        support/resistance, average true range), not from how big a position you want.
      </p>

      <h3>R-multiples and trade evaluation</h3>
      <p>
        Many traders track outcomes in R-multiples — the ratio of profit (or loss) to the dollar
        amount risked. A trade that hits 2R is &quot;a 2R win.&quot; A losing trade that gets out
        at the stop is &quot;a -1R loss.&quot; This standardization lets you compare trade quality
        across positions of different sizes. A profitable trader generally has an average R per
        trade above zero — even if their win rate is below 50%, the size of their wins relative to
        their losses keeps the expectancy positive.
      </p>

      <h3>Combining with Kelly</h3>
      <p>
        This calculator answers &quot;given that I want to risk X% of account per trade, how many
        shares?&quot; It does not tell you what X% should be. For that, see the{' '}
        <a href="/kelly-criterion-calculator" className="text-accent">
          Kelly criterion calculator
        </a>{' '}
        — it derives the optimal X% from your edge and win/loss profile.
      </p>
    </div>
  );
}
