import React, { useState } from 'react';
import {
  Activity, Award, Dumbbell, Flame, QrCode, Sparkles, Trophy,
} from 'lucide-react';
import {
  AchievementCollectionFeature,
  FitnessPassportFeature,
  GymLeagueFeature,
  StreakProtectionFeature,
} from './premium/PassportAndLeague';
import {
  MuscleMapExplorerFeature,
  PersonalRecordWallFeature,
} from './premium/TrainingTools';
import {
  MyGymWrappedFeature,
} from './premium/GymServices';

const CATEGORIES = [
  {
    id: 'training',
    label: 'Training & PRs',
    items: [
      { id: 'muscles', label: 'Muscle Map', icon: Activity },
      { id: 'prs', label: 'PR Wall', icon: Trophy },
    ],
  },
  {
    id: 'identity',
    label: 'Identity & Progress',
    items: [
      { id: 'passport', label: 'Fitness Passport', icon: QrCode },
      { id: 'streak', label: 'Streak Shield', icon: Flame },
      { id: 'league', label: 'Gym League', icon: Dumbbell },
      { id: 'achievements', label: 'Achievements', icon: Award },
      { id: 'wrapped', label: 'Gym Wrapped', icon: Sparkles },
    ],
  },
];

export function PremiumHubPage({
  token,
  user,
  clients = [],
  onNotify,
  initialFeature = 'muscles',
}) {
  const initialCategory = CATEGORIES.find((c) => c.items.some((i) => i.id === initialFeature))?.id || 'training';
  const [categoryId, setCategoryId] = useState(initialCategory);
  const [activeId, setActiveId] = useState(
    CATEGORIES.some((c) => c.items.some((i) => i.id === initialFeature)) ? initialFeature : 'muscles'
  );

  const activeCategory = CATEGORIES.find((c) => c.id === categoryId) || CATEGORIES[0];

  const selectCategory = (cat) => {
    setCategoryId(cat.id);
    if (!cat.items.some((i) => i.id === activeId)) {
      setActiveId(cat.items[0].id);
    }
  };

  return (
    <div className="premium-hub">
      <div className="hub-category-bar">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={categoryId === cat.id ? 'btn-primary small' : 'btn-outline small'}
            onClick={() => selectCategory(cat)}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="hub-feature-pills">
        {activeCategory.items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`hub-pill ${activeId === item.id ? 'active' : ''}`}
              onClick={() => setActiveId(item.id)}
            >
              <Icon size={14} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {activeId === 'muscles' && <MuscleMapExplorerFeature token={token} onNotify={onNotify} />}
      {activeId === 'prs' && <PersonalRecordWallFeature token={token} user={user} clients={clients} onNotify={onNotify} />}

      {activeId === 'passport' && <FitnessPassportFeature token={token} user={user} clients={clients} onNotify={onNotify} />}
      {activeId === 'streak' && <StreakProtectionFeature token={token} user={user} clients={clients} onNotify={onNotify} />}
      {activeId === 'league' && <GymLeagueFeature token={token} user={user} clients={clients} onNotify={onNotify} />}
      {activeId === 'achievements' && <AchievementCollectionFeature token={token} onNotify={onNotify} />}
      {activeId === 'wrapped' && <MyGymWrappedFeature token={token} onNotify={onNotify} />}
    </div>
  );
}
