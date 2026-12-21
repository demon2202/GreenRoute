import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { getCachedData, setCachedData } from '../utils/cache';
import { computeEquivalences } from '../utils/co2Equivalences';
import './Leaderboard.css';

/* ── Small, specific marks used for CO₂ equivalences ── */
const EQUIV_PATHS = {
  tree: (
    <>
      <path d="M12 22v-4" />
      <path d="m8 18 4-10 4 10H8Z" />
      <path d="m9 13 3-7 3 7H9Z" />
    </>
  ),
  car: (
    <>
      <path d="M4 16v-3l2-5h12l2 5v3" />
      <path d="M4 13h16" />
      <circle cx="7" cy="17" r="1.6" />
      <circle cx="17" cy="17" r="1.6" />
    </>
  ),
  plug: (
    <>
      <path d="M9 2v6M15 2v6" />
      <path d="M6 8h12v3a6 6 0 0 1-12 0V8Z" />
      <path d="M12 17v5" />
    </>
  ),
  bottle: (
    <>
      <path d="M10 2h4v3l1.5 2v13a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V7L10 5V2Z" />
      <path d="M10 11h4" />
    </>
  ),
};

const EquivIcon = ({ name }) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
    {EQUIV_PATHS[name]}
  </svg>
);

const SearchIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.55 }}>
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

const CloseIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

/* ── Avatar: a squircle, not another generic circle ── */
const LeaderboardAvatar = ({ name, image, size = 36 }) => {
  const initials = (name || 'U')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'U';

  return image ? (
    <img
      src={image}
      alt=""
      className="lb-avatar"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="lb-avatar lb-avatar-fallback"
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.32) }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
};

const GREEN_CATEGORIES = [
  { id: 'co2', label: 'CO₂ saved', field: 'totalCo2Saved' },
  { id: 'distance', label: 'Distance', field: 'totalDistance' },
  { id: 'trips', label: 'Journeys', field: 'totalTrips' },
];

const formatNumber = (value, digits = 0) => {
  const n = Number(value) || 0;
  return n.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
};

const formatCo2 = (value) => {
  const n = Number(value) || 0;
  return formatNumber(n, n > 0 && n < 10 ? 2 : 1);
};

const journeyLabel = (value) => {
  const n = Number(value) || 0;
  return `${formatNumber(n, 0)} ${n === 1 ? 'journey' : 'journeys'}`;
};

const greenMetric = (person, category) => {
  if (category.id === 'distance') {
    return { value: formatNumber(person.totalDistance, 1), unit: 'km' };
  }
  if (category.id === 'trips') {
    const trips = Number(person.totalTrips) || 0;
    return { value: formatNumber(trips, 0), unit: trips === 1 ? 'journey' : 'journeys' };
  }
  return { value: formatCo2(person.totalCo2Saved), unit: 'kg CO₂' };
};

const greenSecondary = (person, category) => {
  if (category.id === 'co2') return journeyLabel(person.totalTrips);
  if (category.id === 'distance') return `${journeyLabel(person.totalTrips)} · ${formatCo2(person.totalCo2Saved)} kg CO₂`;
  return `${formatNumber(person.totalDistance, 1)} km · ${formatCo2(person.totalCo2Saved)} kg CO₂`;
};

/* Supporting metrics shown beside the active ranking column, so a wide
   leaderboard reads as a ledger instead of one stranded number per row. */
const GREEN_SUPPORT_COLUMNS = [
  { id: 'trips', label: 'Journeys', render: (p) => formatNumber(p.totalTrips, 0) },
  { id: 'distance', label: 'Distance', render: (p) => `${formatNumber(p.totalDistance, 1)} km` },
  { id: 'co2', label: 'CO₂ saved', render: (p) => `${formatCo2(p.totalCo2Saved)} kg` },
];

const territorySecondary = (person) =>
  `${formatNumber(person.cellsCount, 0)} ${Number(person.cellsCount) === 1 ? 'cell' : 'cells'} · ${formatNumber(person.areaKm2, 1)} km²`;

const countLabel = (count, singular, plural) =>
  `${count} ${Number(count) === 1 ? singular : plural}`;

/* ── Main component ── */
const Leaderboard = ({ user }) => {
  const [activeTab, setActiveTab] = useState('green');
  const [sortBy, setSortBy] = useState('empireScore');
  const [greenCategory, setGreenCategory] = useState('co2');

  const cachedGreen = getCachedData('leaderboard_green', { list: [], user: null });
  const cachedTerritory = getCachedData('leaderboard_territory', { list: [], user: null, active: [], aggressive: [] });

  const [greenList, setGreenList] = useState(cachedGreen.list);
  const [currentGreenUser, setCurrentGreenUser] = useState(cachedGreen.user);

  const [territoryList, setTerritoryList] = useState(cachedTerritory.list);
  const [currentTerritoryUser, setCurrentTerritoryUser] = useState(cachedTerritory.user);
  const [mostActiveToday, setMostActiveToday] = useState(cachedTerritory.active || []);
  const [mostAggressive, setMostAggressive] = useState(cachedTerritory.aggressive || []);

  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(
    cachedGreen.list.length === 0 && cachedTerritory.list.length === 0
  );

  const fetchGreenLeaderboard = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/leaderboard');
      const list = data.leaderboard || [];
      const curUser = data.currentUser || null;
      setGreenList(list);
      setCurrentGreenUser(curUser);
      setCachedData('leaderboard_green', { list, user: curUser });
    } catch (err) {
      console.error('Green leaderboard fetch error:', err);
    }
  }, []);

  const fetchTerritoryLeaderboard = useCallback(async () => {
    try {
      const [leaderboardRes, activeRes, aggressiveRes] = await Promise.all([
        axios.get(`/api/territory/leaderboard?sortBy=${sortBy}`),
        axios.get('/api/territory/leaderboard/active'),
        axios.get('/api/territory/leaderboard/aggressive'),
      ]);
      const list = leaderboardRes.data.leaderboard || [];
      const curUser = leaderboardRes.data.currentUser || null;
      const active = activeRes.data || [];
      const aggressive = aggressiveRes.data || [];
      setTerritoryList(list);
      setCurrentTerritoryUser(curUser);
      setMostActiveToday(active);
      setMostAggressive(aggressive);
      setCachedData('leaderboard_territory', { list, user: curUser, active, aggressive });
    } catch (err) {
      console.error('Territory leaderboard fetch error:', err);
    }
  }, [sortBy]);

  useEffect(() => {
    let current = true;
    (async () => {
      if (activeTab === 'green') {
        if (greenList.length === 0) setLoading(true);
        await fetchGreenLeaderboard();
      } else {
        if (territoryList.length === 0) setLoading(true);
        await fetchTerritoryLeaderboard();
      }
      if (current) setLoading(false);
    })();
    return () => { current = false; };
    // Lists are intentionally read only for the initial skeleton decision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, sortBy]);

  const category = GREEN_CATEGORIES.find(c => c.id === greenCategory) || GREEN_CATEGORIES[0];

  const applyCategorySort = (list) => {
    if (greenCategory === 'co2') return list;
    const sorted = [...list].sort(
      (a, b) => (Number(b[category.field]) || 0) - (Number(a[category.field]) || 0)
    );
    return sorted.map((u, i) => ({ ...u, rank: i + 1 }));
  };

  const meId = user?._id || user?.id;
  const isMe = (person) => meId && String(meId) === String(person.userId);

  const rankedGreenList = applyCategorySort(greenList);
  const rankedBaseList = activeTab === 'green' ? rankedGreenList : territoryList;
  const q = query.trim().toLowerCase();
  const filtered = q
    ? rankedBaseList.filter(u => (u.displayName || '').toLowerCase().includes(q))
    : rankedBaseList;
  const standingGreenUser =
    rankedGreenList.find(u => meId && String(u.userId) === String(meId)) || currentGreenUser;
  const supportColumns = GREEN_SUPPORT_COLUMNS.filter(col => col.id !== category.id);
  const first = filtered.find(u => u.rank === 1);
  const second = filtered.find(u => u.rank === 2);
  const third = filtered.find(u => u.rank === 3);
  const remainingList = filtered.filter(u => u.rank > 3);
  const podium = [first, second, third].filter(Boolean);

  /* ── Skeleton, never a spinner ── */
  if (loading) {
    return (
      <div className="lb-page">
        <div className="lb-shell" aria-busy="true" aria-label="Loading standings">
          <div className="lb-skeleton-head">
            <span className="lb-sk lb-sk-title" />
            <span className="lb-sk lb-sk-sub" />
          </div>
          <div className="lb-skeleton-podium">
            {[1, 2, 3].map(i => <span key={i} className="lb-sk lb-sk-podium-card" />)}
          </div>
          <div className="lb-skeleton-rows">
            {[1, 2, 3, 4, 5].map(i => <span key={i} className="lb-sk lb-sk-row" />)}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="lb-page">
      <div className="lb-shell">
        <header className="lb-header">
          <div className="lb-heading">
            <h1>Leaderboard</h1>
            <p className="lb-sub">
              The carbon saved and the ground held by the people moving through GreenRoute.
            </p>
          </div>

          <div className="lb-tabs" role="tablist" aria-label="Leaderboard view">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'green'}
              className={activeTab === 'green' ? 'active' : ''}
              onClick={() => { setActiveTab('green'); setQuery(''); }}
            >
              Carbon
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'territory'}
              className={activeTab === 'territory' ? 'active' : ''}
              onClick={() => { setActiveTab('territory'); setQuery(''); }}
            >
              Territory
            </button>
          </div>
        </header>

        <YourStandingCard
          user={user}
          currentUser={activeTab === 'green' ? standingGreenUser : currentTerritoryUser}
          activeTab={activeTab}
          categoryId={greenCategory}
          totalUsers={rankedBaseList.length}
          leader={rankedBaseList[0] || null}
        />

        {activeTab === 'green' ? (
          <div className="lb-categories" role="group" aria-label="Rank carbon standings by">
            <span className="lb-categories-label">Rank by</span>
            {GREEN_CATEGORIES.map(cat => (
              <button
                key={cat.id}
                type="button"
                className={greenCategory === cat.id ? 'active' : ''}
                aria-pressed={greenCategory === cat.id}
                onClick={() => setGreenCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="lb-territory-bar">
            <label className="lb-sort">
              <span>Rank by</span>
              <select value={sortBy} onChange={e => setSortBy(e.target.value)}>
                <option value="empireScore">Territory score</option>
                <option value="cellsCount">Area owned</option>
                <option value="captures">Captures</option>
                <option value="defenses">Defenses</option>
              </select>
            </label>

            <div className="lb-notes">
              {mostActiveToday[0] && (
                <span className="lb-note">
                  <b>Most active today</b>
                  {mostActiveToday[0].userName} · {countLabel(mostActiveToday[0].count, 'action', 'actions')}
                </span>
              )}
              {mostAggressive[0] && (
                <span className="lb-note">
                  <b>Most aggressive</b>
                  {mostAggressive[0].userName} · {countLabel(mostAggressive[0].count, 'steal', 'steals')}
                </span>
              )}
            </div>
          </div>
        )}

        {podium.length > 0 && !query && (
          <section className="lb-podium" aria-label="Top three">
            {podium.map(person => {
              const metric = activeTab === 'green'
                ? greenMetric(person, category)
                : { value: formatNumber(person.empireScore, 0), unit: 'pts' };
              const secondary = activeTab === 'green'
                ? greenSecondary(person, category)
                : territorySecondary(person);

              return (
                <article
                  key={person.userId}
                  className={`lb-podium-entry ${person.rank === 1 ? 'first' : ''}`}
                >
                  <span className="lb-podium-rank">{String(person.rank).padStart(2, '0')}</span>
                  <div className="lb-podium-person">
                    <LeaderboardAvatar
                      name={person.displayName}
                      image={person.image}
                      size={person.rank === 1 ? 52 : 42}
                    />
                    <div>
                      <h3>
                        {person.displayName}
                        {isMe(person) && <span className="lb-you">You</span>}
                      </h3>
                      <p>{secondary}</p>
                    </div>
                  </div>
                  <strong className="lb-podium-value">
                    {metric.value}<span>{metric.unit}</span>
                  </strong>
                </article>
              );
            })}
          </section>
        )}

        <div className="lb-list-head">
          <h2>{query ? 'Search results' : 'Standings'}</h2>
          <div className="lb-search">
            <SearchIcon />
            <input
              type="text"
              placeholder="Search by name"
              aria-label="Search standings by name"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
                <CloseIcon />
              </button>
            )}
          </div>
        </div>

        <div className="lb-table-wrap">
          <table className="lb-table">
            <thead>
              {activeTab === 'green' ? (
                <tr>
                  <th className="lb-col-rank">Rank</th>
                  <th>Champion</th>
                  {supportColumns.map(col => (
                    <th key={col.id} className="lb-col-num">{col.label}</th>
                  ))}
                  <th className="lb-col-num">{category.label}</th>
                </tr>
              ) : (
                <tr>
                  <th className="lb-col-rank">Rank</th>
                  <th>Champion</th>
                  <th>Territory score</th>
                  <th>Area owned</th>
                  <th>Captures</th>
                  <th>Defenses</th>
                </tr>
              )}
            </thead>
            <tbody>
              {(query ? filtered : remainingList).map(person => {
                const metric = activeTab === 'green'
                  ? greenMetric(person, category)
                  : { value: formatNumber(person.empireScore, 0), unit: 'pts' };

                return (
                  <tr key={person.userId} className={isMe(person) ? 'me' : undefined}>
                    <td className="lb-rank">{String(person.rank).padStart(2, '0')}</td>
                    <td>
                      <div className="lb-person">
                        <LeaderboardAvatar name={person.displayName} image={person.image} size={32} />
                        <div>
                          <div className="lb-person-name">
                            {person.displayName}
                            {isMe(person) && <span className="lb-you">You</span>}
                          </div>
                          <div className="lb-person-sub">
                            {activeTab === 'green'
                              ? greenSecondary(person, category)
                              : territorySecondary(person)}
                          </div>
                        </div>
                      </div>
                    </td>
                    {activeTab === 'green' && supportColumns.map(col => (
                      <td key={col.id} className="lb-col-num lb-support-metric">{col.render(person)}</td>
                    ))}
                    <td className="lb-col-num">
                      <span className="lb-metric">
                        {metric.value} <span>{metric.unit}</span>
                      </span>
                    </td>
                    {activeTab === 'territory' && (
                      <>
                        <td>{formatNumber(person.areaKm2, 1)} km²</td>
                        <td>{formatNumber(person.successfulCaptures, 0)}</td>
                        <td>{formatNumber(person.successfulDefenses, 0)}</td>
                      </>
                    )}
                  </tr>
                );
              })}

              {(query ? filtered : remainingList).length === 0 && (
                <tr>
                  <td colSpan={activeTab === 'green' ? 5 : 6} className="lb-empty">
                    {query
                      ? 'No one matches that name. Try a shorter search.'
                      : 'Only the top three are on the board so far. Log a trip or claim some ground to join them.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* ── Your standing: a strip, not another card ── */
function YourStandingCard({ user, currentUser, activeTab, categoryId, totalUsers, leader }) {
  const greenField = categoryId === 'distance'
    ? 'totalDistance'
    : categoryId === 'trips'
      ? 'totalTrips'
      : 'totalCo2Saved';
  const userFallback = categoryId === 'distance'
    ? user?.stats?.totalDistance
    : categoryId === 'trips'
      ? user?.stats?.totalTrips
      : user?.stats?.totalCo2Saved;
  const myScore = activeTab === 'green'
    ? Number(currentUser?.[greenField] ?? userFallback ?? 0)
    : Number(currentUser?.empireScore ?? user?.territoryStats?.empireScore ?? 0);
  const myRank = currentUser?.rank || '-';
  const myTrips = currentUser?.totalTrips ?? user?.stats?.totalTrips ?? 0;
  const leaderScore = activeTab === 'green'
    ? Number(leader?.[greenField] || 0)
    : Number(leader?.empireScore || 0);
  const pctBehind = (leaderScore > 0 && myScore > 0)
    ? Math.round((1 - myScore / leaderScore) * 100)
    : null;

  const isCo2 = activeTab === 'green' && categoryId === 'co2';
  const equiv = isCo2 ? computeEquivalences(myScore) : null;
  const rankNumber = Number(myRank);
  const hasRank = Number.isFinite(rankNumber) && rankNumber > 0 && totalUsers > 0;
  const topPercent = hasRank ? Math.max(1, Math.round((rankNumber / totalUsers) * 100)) : null;
  const aheadCount = hasRank ? Math.max(totalUsers - rankNumber, 0) : 0;

  const scoreLabel = activeTab !== 'green'
    ? `${formatNumber(myScore, 0)} territory pts`
    : categoryId === 'distance'
      ? `${formatNumber(myScore, 1)} km travelled`
      : categoryId === 'trips'
        ? journeyLabel(myScore)
        : `${formatCo2(myScore)} kg CO₂ saved`;

  let subtext = '';
  if (typeof myRank === 'number') {
    if (myRank <= 3) subtext = 'You are on the podium.';
    else {
      const climb = myRank <= 10 ? myRank - 3 : myRank <= 50 ? myRank - 10 : myRank - 50;
      const target = myRank <= 10 ? 'the podium' : myRank <= 50 ? 'the top ten' : 'the top fifty';
      subtext = `Climb ${countLabel(climb, 'place', 'places')} to reach ${target}.`;
    }
  } else if (pctBehind !== null) {
    subtext = `You are ${pctBehind}% behind the leader.`;
  } else {
    subtext = 'Log a trip to enter the standings.';
  }

  return (
    <section className="lb-standing" aria-label="Your standing">
      <div className="lb-standing-rank">
        <span>{typeof myRank === 'number' ? `#${myRank}` : '-'}</span>
        <small>your rank</small>
      </div>

      <div className="lb-standing-body">
        <div className="lb-standing-line">
          <strong>{scoreLabel}</strong>
          {activeTab === 'green' && categoryId !== 'trips' && (
            <span>{journeyLabel(myTrips)}</span>
          )}
          {typeof myRank === 'number' && totalUsers > 0 && (
            <span className="lb-standing-total">of {totalUsers} listed</span>
          )}
        </div>
        <p>{subtext}</p>

        {equiv && myScore > 0 && (
          <div className="lb-equiv">
            <span title="Mature trees absorbing CO₂ for one year"><EquivIcon name="tree" /> {equiv.trees} trees</span>
            <span title="Kilometres of petrol driving avoided"><EquivIcon name="car" /> {equiv.carKm} km</span>
            <span title="Full phone battery charges"><EquivIcon name="plug" /> {equiv.phoneCharges}</span>
            <span title="Plastic bottles not manufactured"><EquivIcon name="bottle" /> {equiv.plasticBottles}</span>
          </div>
        )}
      </div>

      {hasRank && (
        <div className="lb-standing-progress">
          <div className="lb-standing-progress-head">
            <span>This board</span>
            <strong>Top {topPercent}%</strong>
          </div>
          <div
            className="lb-standing-progress-track"
            role="progressbar"
            aria-label="Share of members ranked below you"
            aria-valuemin={0}
            aria-valuemax={totalUsers}
            aria-valuenow={aheadCount}
          >
            <span style={{ width: `${Math.round((aheadCount / totalUsers) * 100)}%` }} />
          </div>
          <p>Ahead of {aheadCount} of {totalUsers} listed.</p>
        </div>
      )}
    </section>
  );
}

export default Leaderboard;
