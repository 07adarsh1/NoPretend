import React from 'react';

const dashboardMetrics = [
  { label: 'Total Revenue', value: '$64,120', change: '+15.4%' },
  { label: 'Active Users', value: '2,940', change: '+9.1%' }
];

const revenueChartData = [
  { month: 'Jan', revenue: 18000 },
  { month: 'Feb', revenue: 21500 },
  { month: 'Mar', revenue: 24620 }
];

export function RevenueAnalytics() {
  return (
    <section>
      <h2>Dashboard Analytics</h2>
      <div>
        {dashboardMetrics.map((m) => (
          <div key={m.label}>
            <span>{m.label}</span>
            <strong>{m.value}</strong>
          </div>
        ))}
      </div>
      <ul>
        {revenueChartData.map((p) => (
          <li key={p.month}>
            {p.month}: ${p.revenue}
          </li>
        ))}
      </ul>
    </section>
  );
}
