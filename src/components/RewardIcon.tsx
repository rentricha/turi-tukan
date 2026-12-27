import { Award, Flower2, Heart, Leaf, Sprout, Sun } from 'lucide-react';
import { RewardIconKey } from '../lib/types';

export function RewardIcon({
  iconKey,
  className = 'w-5 h-5',
}: {
  iconKey: RewardIconKey;
  className?: string;
}) {
  switch (iconKey) {
    case 'sprout':
      return <Sprout className={className} />;
    case 'leaf':
      return <Leaf className={className} />;
    case 'flower':
      return <Flower2 className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'heart':
      return <Heart className={className} />;
    default:
      return <Award className={className} />;
  }
}
