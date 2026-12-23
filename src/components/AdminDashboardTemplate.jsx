import { useId } from 'react';
import { cn } from '../lib/utils.js';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from './ui/admin-dashboard-card.jsx';
import './AdminDashboardTemplate.css';

// Structure from dashboard-01/page and SectionCards; values belong to Jiwalu.
export function DashboardPage({ className, ...props }) {
  return <section className={cn('admin-dashboard-template @container/main min-w-0', className)} {...props} />;
}

export function DashboardHeading({ id, title, children, action }) {
  return <header className="admin-dashboard-heading">
    <div><h1 id={id}>{title}</h1>{children && <p>{children}</p>}</div>
    {action && <div className="admin-dashboard-heading-action">{action}</div>}
  </header>;
}

export function DashboardPanel({ id, title, description, action, className, children }) {
  return <Card as="section" aria-labelledby={id} className={cn('admin-dashboard-panel', className)}>
    <CardHeader>
      <CardTitle as="h2" id={id}>{title}</CardTitle>
      {description && <CardDescription>{description}</CardDescription>}
      {action && <CardAction>{action}</CardAction>}
    </CardHeader>
    <CardContent>{children}</CardContent>
  </Card>;
}

const chartWidth = 1000;
const chartHeight = 232;
const baseline = 222;
const y = (value, maximum) => 9 + (baseline - 9) * (1 - value / maximum);

function curve(points) {
  return points.slice(1).reduce((path, [x2,y2], i) => {
    const [x1,y1] = points[i];
    const mid = (x1 + x2) / 2;
    return `${path} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
  }, 'M ' + points[0].join(' '));
}

function roundScale(maximum) {
  if (maximum < 5) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(maximum / 4));
  const step = Math.ceil(maximum / (4 * magnitude)) * magnitude;
  return step * 4;
}

// Actual chart series are not stacked or summed: recorded
// galleries are a subset of created sessions by session-creation date.
export function DashboardSessionChart({ points }) {
  const gradient = useId();
  const max = roundScale(Math.max(0, ...points.map(point => point.created)));
  const ticks = [max, max * .75, max * .5, max * .25, 0];
  const labels = points.filter((_, index) => points.length <= 4 || [0, Math.round((points.length - 1) / 3), Math.round((points.length - 1) * 2 / 3), points.length - 1].includes(index));
  const series = [['created','created'], ['finalized','finalized']];
  return <div className="admin-dashboard-chart" aria-hidden="true">
    <div className="admin-dashboard-chart-legend"><span data-series="created">Sesi dibuat</span><span data-series="finalized">Galeri tercatat</span></div>
    <div className="admin-dashboard-chart-frame">
      <div className="admin-dashboard-chart-y" aria-hidden="true">{ticks.map(value => <span key={value}>{value}</span>)}</div>
      <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".2" />
            <stop offset="100%" stopColor="currentColor" stopOpacity=".025" />
          </linearGradient>
        </defs>
        {ticks.map(value => <line key={value} x1="0" x2={chartWidth} y1={y(value, max)} y2={y(value, max)} vectorEffect="non-scaling-stroke" />)}
        {series.map(([field, token]) => {
          const vertices = points.map((point, i) => [
            points.length === 1 ? chartWidth / 2 : chartWidth * i / (points.length - 1),
            y(point[field], max),
          ]);
          if (vertices.length === 1) {
            return <ellipse data-series={token} data-values={points[0][field]} key={token} cx={vertices[0][0]} cy={vertices[0][1]} rx="5" ry="3" fill="currentColor" />;
          }
          const line = curve(vertices);
          const area = `${line} L ${chartWidth} ${baseline} H 0 Z`;
          return <g key={token} data-series={token} data-values={points.map(point => point[field]).join(',')}>
            {field === 'created' && <path d={area} fill={`url(#${gradient})`} stroke="none" />}
            <path d={line} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth="1.5" />
          </g>;
        })}
      </svg>
    </div>
    <div className="admin-dashboard-chart-x">{labels.map(item => <span key={item.key}>{item.label.split(' – ')[0]}</span>)}</div>
  </div>;
}
