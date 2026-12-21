import Link from 'next/link';
import { CalculatorShell } from '@/components/CalculatorShell';
import { Faq } from '@/components/FAQ';
import { callQuantOracle } from '@/lib/api';
import { buildMetadata, calculatorJsonLd, faqJsonLd } from '@/lib/seo';
import { faqs } from './faqs';

export const metadata = buildMetadata({
  path: '/crypto-liquidation-calculator',
  title: 'Crypto Liquidation Price Calculator (Long & Short)',
  description:
    'See the price where your leveraged long or short gets liquidated. At 10x with 0.5% maintenance margin that is a 9.5% move; at 50x, just 1.5%. Free, no signup.',
  keywords: [
    'crypto liquidation calculator',
    'liquidation price calculator',
    'leverage calculator',
    'futures liquidation',
    'perpetual swap liquidation',
  ],
});

interface LiquidationResult {
  liquidation_price: number;
  distance_pct: number;
  effective_leverage: number;
  margin_ratio_current: number;
  max_loss_before_liq: number;
  direction: string;
  safe_price_range: { min: number; max: number };
  ms: number;
}

interface Inputs {
  entry_price: number;
  collateral: number;
  leverage: number;
  direction: 'long' | 'short';
  maintenance_margin_rate: number;
  funding_accumulated: number;
}

const DEFAULTS: Inputs = {
  entry_price: 50000,
  collateral: 1000,
  leverage: 10,
  direction: 'long',
  maintenance_margin_rate: 0.005,
  funding_accumulated: 0,
};

// The endpoint derives the liquidation price from position_size and collateral
// and only echoes `leverage` back. Asking for all three let the page show "20×"
// next to a 10× liquidation price, so size is always computed from the other two.
const positionSize = (i: Inputs) => i.collateral * i.leverage;

function parseInputs(sp: Record<string, string | string[] | undefined>): Inputs {
  const num = (v: string | string[] | undefined, fallback: number) => {
    if (v === undefined) return fallback;
    const s = Array.isArray(v) ? v[0] : v;
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  };
  const dir = (v: string | string[] | undefined, fallback: 'long' | 'short') => {
    const s = Array.isArray(v) ? v[0] : v;
    return s === 'short' ? 'short' : s === 'long' ? 'long' : fallback;
  };
  return {
    entry_price: num(sp.entry_price, DEFAULTS.entry_price),
    collateral: num(sp.collateral, DEFAULTS.collateral),
    leverage: num(sp.leverage, DEFAULTS.leverage),
    direction: dir(sp.direction, DEFAULTS.direction),
    maintenance_margin_rate: num(sp.maintenance_margin_rate, DEFAULTS.maintenance_margin_rate),
    funding_accumulated: num(sp.funding_accumulated, DEFAULTS.funding_accumulated),
  };
}

async function calc(inputs: Inputs): Promise<LiquidationResult | null> {
  try {
    return await callQuantOracle<LiquidationResult>('/v1/crypto/liquidation-price', {
      ...inputs,
      position_size: positionSize(inputs),
    } as unknown as Record<string, unknown>);
  } catch {
    return null;
  }
}

export default async function CryptoLiqPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const inputs = parseInputs(sp);
  const result = await calc(inputs);

  const jsonLd = [
    calculatorJsonLd({
      name: 'Crypto Liquidation Price Calculator',
      description:
        'Free liquidation price calculator for leveraged crypto positions on isolated margin, with maintenance-margin and accumulated-funding adjustments.',
      url: 'https://quantoracle.dev/crypto-liquidation-calculator',
    }),
    faqJsonLd(faqs.map((f) => ({ question: f.question, answer: f.plainAnswer }))),
  ];

  return (
    <CalculatorShell
      slug="crypto-liquidation-calculator"
      title="Crypto Liquidation Price Calculator"
      subtitle="Find the price at which a leveraged crypto position gets force-closed. Works for longs and shorts, up to 125× leverage, and accounts for funding you have paid. Isolated-margin model."
      inputs={<InputsCard inputs={inputs} />}
      results={result ? <ResultsCard inputs={inputs} result={result} /> : <ErrorCard />}
      interpretation={
        result && (
          <>
            <Interpretation inputs={inputs} result={result} />
            <WatchCta result={result} />
          </>
        )
      }
      faq={<Faq items={faqs} />}
      jsonLd={jsonLd}
      longform={<Longform />}
    />
  );
}

// First-party cross-sell to QuantOracle Watch — NOT a sponsored slot. Someone
// who just computed a liquidation price is the exact buyer for 24/7 liquidation
// monitoring; the copy goes urgent when the position is already close.
function WatchCta({ result }: { result: LiquidationResult }) {
  const close = result.distance_pct > 0 && result.distance_pct < 20;
  return (
    <div className="mt-6 rounded-lg border border-accent/30 bg-accent/[0.04] p-5">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-accent bg-accent/10 border border-accent/30 rounded px-2 py-0.5">
          QuantOracle Watch
        </span>
        <span className="text-[10px] uppercase tracking-wider text-slate-400">24/7 monitoring</span>
      </div>
      <div className="font-semibold text-slate-100 mb-1">
        {close
          ? `You're ${result.distance_pct.toFixed(1)}% from liquidation — want to be told before it's hit?`
          : "Don't want to recompute this by hand every hour?"}
      </div>
      <p className="text-sm text-slate-300">
        Register this position once and we watch it around the clock — funding-adjusted liquidation
        distance, funding-rate flips, and volatility-regime shifts, pushed to a webhook the moment a
        threshold trips. Free 48-hour trial (no infrastructure needed), then $5 per position for 30 days.
      </p>
      <Link
        href="/writing/crypto-liquidation-alerts-for-agents"
        className="mt-2 inline-block text-sm text-accent hover:underline"
      >
        How QuantOracle Watch works →
      </Link>
    </div>
  );
}

function InputsCard({ inputs }: { inputs: Inputs }) {
  return (
    <form method="GET" className="card">
      <h2 className="text-lg font-semibold mb-4">Inputs</h2>
      <div className="grid grid-cols-2 gap-4">
        <Field name="entry_price" label="Entry price ($)" value={inputs.entry_price} step="any" min="0.01" />
        <Field name="leverage" label="Leverage" value={inputs.leverage} step="any" min="1" max="125" hint="e.g. 10 for 10×" />
        <Field name="collateral" label="Collateral (USD)" value={inputs.collateral} step="any" min="0.01" hint="Your margin, before leverage" />
        <Select
          name="direction"
          label="Direction"
          value={inputs.direction}
          options={[
            { value: 'long', label: 'Long' },
            { value: 'short', label: 'Short' },
          ]}
        />
        <Field
          name="maintenance_margin_rate"
          label="Maintenance margin"
          value={inputs.maintenance_margin_rate}
          step="any"
          min="0"
          hint="0.005 = 0.5% (typical for majors)"
        />
        <Field
          name="funding_accumulated"
          label="Funding paid so far ($)"
          value={inputs.funding_accumulated}
          step="any"
          hint="Use a negative number if you received funding"
        />
      </div>
      <button type="submit" className="btn-primary w-full mt-5">
        Calculate
      </button>
      <p className="mt-3 text-xs text-slate-500">
        Calls the deterministic <code className="text-slate-300">/v1/crypto/liquidation-price</code>{' '}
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

function Select({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <select name={name} defaultValue={value} className="field-input">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ResultsCard({ inputs, result }: { inputs: Inputs; result: LiquidationResult }) {
  return (
    <div className="card">
      <div className="flex items-baseline justify-between mb-4 gap-3 flex-wrap">
        <h2 className="text-lg font-semibold">Results</h2>
        <span className="text-xs text-slate-500">
          {inputs.direction} {inputs.leverage}× · $
          {inputs.entry_price.toLocaleString()} entry · ${inputs.collateral.toLocaleString()}{' '}
          collateral · {(inputs.maintenance_margin_rate * 100).toFixed(2)}% mm
        </span>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6">
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">Liquidation price</div>
          <div className="font-mono text-3xl tabular-nums text-chart-loss">
            ${result.liquidation_price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">Distance to liquidation</div>
          <div className="font-mono text-3xl tabular-nums text-accent">
            {result.distance_pct.toFixed(2)}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            from entry of ${inputs.entry_price.toLocaleString()}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Stat
          label="Position size"
          value={`$${positionSize(inputs).toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
        />
        <Stat label="Current margin ratio" value={`${(result.margin_ratio_current * 100).toFixed(2)}%`} />
        <Stat
          label="Max loss before liq"
          value={`$${result.max_loss_before_liq.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
        />
        <Stat
          label="Maintenance margin"
          value={`$${(positionSize(inputs) * inputs.maintenance_margin_rate).toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
        />
        <Stat
          label="Safe while price is"
          value={`${inputs.direction === 'long' ? 'above' : 'below'} $${result.liquidation_price.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
        />
        <Stat label="Compute time" value={`${result.ms.toFixed(0)} ms`} />
      </div>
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
        Make sure entry price, collateral, and leverage are all positive numbers.
      </p>
    </div>
  );
}

function Interpretation({ inputs, result }: { inputs: Inputs; result: LiquidationResult }) {
  const tier =
    result.distance_pct > 25
      ? 'comfortably far — even sharp adverse moves should not threaten the position'
      : result.distance_pct > 10
        ? 'meaningful — routine market noise will not liquidate, but a typical daily move could put it close'
        : result.distance_pct > 5
          ? 'tight — single-day adverse moves of this magnitude are common in crypto, especially on high-vol days'
          : 'extremely tight — a routine intraday move could wipe out the position';
  return (
    <p>
      Your {inputs.direction} position is liquidated if the price moves to{' '}
      <strong>${result.liquidation_price.toFixed(2)}</strong>, which is{' '}
      <strong>{result.distance_pct.toFixed(2)}%</strong> away from your entry — {tier}. Worst-case
      loss before liquidation is{' '}
      <strong>
        $
        {result.max_loss_before_liq.toLocaleString(undefined, { maximumFractionDigits: 2 })}
      </strong>
      , approximately your full collateral.
    </p>
  );
}

const EXAMPLE_ENTRY = 50_000;
const EXAMPLE_MMR = 0.005;
const EXAMPLE_LEVERAGES = [2, 3, 5, 10, 20, 50, 100];

function LeverageTable() {
  const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  const th = 'px-3 py-2 text-xs uppercase tracking-wide text-slate-400';
  const td = 'px-3 py-2 text-right font-mono text-slate-100';
  return (
    <div className="overflow-x-auto rounded-md border border-ink-700/40 mb-4">
      <table className="w-full text-sm">
        <thead className="bg-ink-800/40">
          <tr>
            <th className={`text-left ${th}`}>Leverage</th>
            <th className={`text-right ${th}`}>Move to liquidation</th>
            <th className={`text-right ${th}`}>Long</th>
            <th className={`text-right ${th}`}>Short</th>
          </tr>
        </thead>
        <tbody>
          {EXAMPLE_LEVERAGES.map((lev) => {
            const move = 1 / lev - EXAMPLE_MMR;
            return (
              <tr key={lev} className="border-t border-ink-700/40">
                <td className="px-3 py-2 text-slate-300">{lev}×</td>
                <td className={td}>{(move * 100).toFixed(1)}%</td>
                <td className={td}>{usd(EXAMPLE_ENTRY * (1 - move))}</td>
                <td className={td}>{usd(EXAMPLE_ENTRY * (1 + move))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Longform() {
  return (
    <div>
      <h2>How crypto liquidations work</h2>
      <p>
        Crypto exchanges let you trade with leverage — borrow against your collateral to take
        positions larger than your account. The mechanic that makes this possible is automated
        liquidation: if the position moves against you far enough that your collateral is
        insufficient to cover further losses, the exchange force-closes the position to protect
        itself. You lose most or all of your collateral in the process.
      </p>

      <h3>How to calculate a crypto futures liquidation price</h3>
      <p>
        For an <strong>isolated-margin long</strong>:
      </p>
      <pre className="bg-ink-800 border border-ink-700 rounded-md p-3 text-xs overflow-x-auto">
        <code>{`liquidation_price = entry × (1 − 1/leverage + maintenance_margin)`}</code>
      </pre>
      <p>
        For a <strong>short</strong>, flip the signs:
      </p>
      <pre className="bg-ink-800 border border-ink-700 rounded-md p-3 text-xs overflow-x-auto">
        <code>{`liquidation_price = entry × (1 + 1/leverage − maintenance_margin)`}</code>
      </pre>

      <h3>Worked example: a 10× Bitcoin long</h3>
      <p>You put up $1,000 at 10× leverage and go long Bitcoin at $50,000.</p>
      <ol className="list-decimal list-inside space-y-1 text-sm mb-4">
        <li>Position size: $1,000 × 10 = $10,000.</li>
        <li>Maintenance margin at 0.5%: $10,000 × 0.005 = $50.</li>
        <li>Loss you can absorb: $1,000 − $50 = $950, which is 9.5% of the position.</li>
        <li>Liquidation price: $50,000 × (1 − 0.095) = $45,250.</li>
      </ol>
      <p>
        The same trade as a short is liquidated 9.5% above entry, at $54,750. If you have also paid
        $100 in funding, you can only absorb $850, and the long is liquidated sooner, at $45,750.
      </p>

      <h3>Liquidation price by leverage</h3>
      <p>
        For a $50,000 entry with 0.5% maintenance margin and no funding. Doubling your leverage
        cuts your room to move by more than half:
      </p>
      <LeverageTable />

      <h3>Why your real liquidation might differ</h3>
      <ul className="list-disc list-inside space-y-1 text-sm">
        <li>
          <strong>Funding payments</strong> on perpetual swaps drift your effective collateral up
          or down. Long the funding-positive side: you pay, and your liquidation creeps closer.
        </li>
        <li>
          <strong>Tiered maintenance margin.</strong> Most exchanges raise the maintenance margin
          requirement as your position size grows. A position large enough to push you into a
          higher tier has a closer liquidation than the base-tier formula suggests.
        </li>
        <li>
          <strong>Entry value or current value.</strong> This calculator charges maintenance margin
          on the position&apos;s value at entry. Some exchanges use its value at the current mark
          price, which shifts the result slightly: about $24 in the 10× example above.
        </li>
        <li>
          <strong>Cross vs isolated margin.</strong> In cross margin, the exchange uses your full
          account equity, including PnL from other positions, in the liquidation calculation. This
          gives more buffer per position but exposes the entire account if many positions move
          together.
        </li>
        <li>
          <strong>Trading fees.</strong> Some exchanges include exit-side fees in the liquidation
          calculation, which moves the effective liquidation closer.
        </li>
      </ul>

      <h3>Practical implications</h3>
      <p>
        The lesson the math forces is uncomfortable: high leverage looks profitable in the
        scenarios where you win, and instantly catastrophic in the scenarios where you lose. A
        100× leveraged position that is correct 99% of the time still loses everything in one bad
        outcome. Most experienced crypto traders cap leverage at 2-5× for positions held more than
        a few hours, and reserve double-digit leverage for tightly-stop-lossed scalp trades.
      </p>

      <h3>Related calculators</h3>
      <p>
        Use the{' '}
        <a href="/position-size-calculator" className="text-accent">
          position-size calculator
        </a>{' '}
        to size positions consistently from a stop-loss-based risk rule. Use the{' '}
        <a href="/kelly-criterion-calculator" className="text-accent">
          Kelly calculator
        </a>{' '}
        to derive what fraction of your account you should risk per trade given your edge.
      </p>
    </div>
  );
}
