export type HealthGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export function healthGrade(score?: number | null): HealthGrade | null {
  if (score == null) return null;
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

export function gradeColorClass(grade: HealthGrade | null): string {
  switch (grade) {
    case 'A': return 'text-green-400';
    case 'B': return 'text-blue-400';
    case 'C': return 'text-yellow-400';
    default:  return 'text-red-400';
  }
}

export function gradeBgClass(grade: HealthGrade | null): string {
  switch (grade) {
    case 'A': return 'bg-green-900 text-green-400';
    case 'B': return 'bg-blue-900 text-blue-400';
    case 'C': return 'bg-yellow-900 text-yellow-400';
    default:  return 'bg-red-900 text-red-400';
  }
}
