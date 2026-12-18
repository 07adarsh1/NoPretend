import React from 'react';

const dashboardMetrics = [
  { label: 'Total Revenue', value: '$48,290', change: '+12.5%' },
  { label: 'Active Users', value: '1,284', change: '+8.2%' },
  { label: 'Conversion Rate', value: '3.8%', change: '+0.4%' }
];

const revenueChartData = [
  { month: 'Jan', revenue: 12400, users: 410 },
  { month: 'Feb', revenue: 15800, users: 530 },
  { month: 'Mar', revenue: 19200, users: 690 },
  { month: 'Apr', revenue: 24500, users: 840 }
];

export function AnalyticsDashboard() {
  return (
    <section>
      <h2>Revenue Analytics</h2>
      <div>
        {dashboardMetrics.map((m) => (
          <div key={m.label}>
            <span>{m.label}</span>
            <strong>{m.value}</strong>
            <small>{m.change}</small>
          </div>
        ))}
      </div>
      <ul>
        {revenueChartData.map((point) => (
          <li key={point.month}>
            {point.month}: ${point.revenue} ({point.users} users)
          </li>
        ))}
      </ul>
    </section>
  );
}
