import React, { useEffect, useState } from 'react';

interface SearchFilterBarProps {
  onSearch: (query: string) => void;
}

export function SearchFilterBar({ onSearch }: SearchFilterBarProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      onSearch(query);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, onSearch]);

  return (
    <div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search orders..."
      />
    </div>
  );
}
