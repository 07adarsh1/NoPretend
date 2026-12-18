import React, { useEffect, useState } from 'react';

interface AnalyticsSummary {
  revenue: number;
  activeUsers: number;
}

export function AnalyticsView() {
  const [stats, setStats] = useState<AnalyticsSummary | null>(null);

  useEffect(() => {
    fetch('/api/analytics')
      .then((res) => res.json())
      .then((data: AnalyticsSummary) => setStats(data));
  }, []);

  if (!stats) return <p>Loading analytics...</p>;

  return (
    <div>
      <p>Revenue: ${stats.revenue}</p>
      <p>Active Users: {stats.activeUsers}</p>
    </div>
  );
}
