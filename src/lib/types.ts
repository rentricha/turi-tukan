import { Timestamp } from 'firebase/firestore';

export type UserRole = 'siswa' | 'guru' | 'orang_tua' | 'admin';

export type IllustrationKey =
  | 'friends'
  | 'teacher'
  | 'nature'
  | 'help'
  | 'share'
  | 'family';

export type ThemeStatus = 'active' | 'conditional' | 'archived';

export type ReportStatus = 'draft' | 'submitted' | 'revision' | 'approved';

export type RewardIconKey =
  | 'sprout'
  | 'leaf'
  | 'flower'
  | 'sun'
  | 'heart'
  | 'award';

export type NotificationType =
  | 'info'
  | 'approved'
  | 'revision'
  | 'reminder'
  | 'parent';

export interface UserProfile {
  uid: string;
  username?: string;
  fullName: string;
  role: UserRole;
  classId?: string;
  className?: string;
  parentUid?: string;
  parentName?: string;
  linkedProfileUid?: string;
  teacherClassIds?: string[];
  linkedStudentIds?: string[];
  studentNumber?: string;
  nisn?: string;
  birthPlaceDate?: string;
  employeeNo?: string;
  hasEmailAccount?: boolean;
  isActive: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface UserContactPrivate {
  email?: string;
  phone?: string;
  updatedAt?: Timestamp | null;
}

export interface AccountInvitation {
  id: string;
  email: string;
  username?: string;
  targetProfileUid: string;
  fullName: string;
  role: UserRole;
  classId?: string;
  className?: string;
  parentUid?: string;
  parentName?: string;
  teacherClassIds?: string[];
  linkedStudentIds?: string[];
  studentNumber?: string;
  nisn?: string;
  birthPlaceDate?: string;
  employeeNo?: string;
  status: 'pending' | 'claimed';
  claimedByUid?: string;
  updatedAt?: Timestamp | null;
}

export interface SchoolClass {
  id: string;
  name: string;
  gradeLevel: number;
  academicYear: string;
  teacherUid?: string;
  teacherName?: string;
  isActive: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface KindnessTheme {
  id: string;
  themeName: string;
  weekday: number; // 1 = Senin .. 6 = Sabtu
  weekdayLabel: string;
  description: string;
  exampleActions: string[];
  illustrationKey: IllustrationKey;
  status: ThemeStatus;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface KindnessReport {
  id: string;
  studentUid: string;
  studentName: string;
  classId: string;
  className: string;
  themeId: string;
  themeName: string;
  activityDate: string; // YYYY-MM-DD
  actionSummary: string;
  story: string;
  photoUrl?: string;
  photoConsent?: boolean;
  hasLocalPhoto?: boolean;
  status: ReportStatus;
  latestTeacherNote?: string;
  verifiedByUid?: string;
  verifiedByName?: string;
  verifiedAt?: Timestamp | null;
  parentConfirmed: boolean;
  parentNote?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  submittedAt?: Timestamp | null;
}

export interface VerificationRecord {
  id: string;
  teacherUid: string;
  teacherName: string;
  decision: 'approved' | 'revision';
  note: string;
  verifiedAt?: Timestamp | null;
}

export interface ParentConfirmation {
  id: string;
  parentUid: string;
  parentName: string;
  confirmed: boolean;
  note: string;
  createdAt?: Timestamp | null;
}

export interface Reward {
  id: string;
  rewardName: string;
  description: string;
  criteriaLeaves: number;
  iconKey: RewardIconKey;
  active: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface StudentReward {
  id: string;
  studentUid: string;
  classId: string;
  rewardId: string;
  rewardName: string;
  iconKey: RewardIconKey;
  earnedAt?: Timestamp | null;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  isRead: boolean;
  relatedReportId?: string;
  createdAt?: Timestamp | null;
}

export interface SchoolSettings {
  schoolName: string;
  npsn?: string;
  schoolLevel?: string;
  address?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  schoolPhone?: string;
  schoolEmail?: string;
  website?: string;
  principalName?: string;
  principalNip?: string;
  coordinatorName?: string;
  motto?: string;
  logoUrl?: string;
  hasLocalLogo?: boolean;
  academicYear: string;
  semester?: 'Ganjil' | 'Genap';
  periodStart: string;
  periodEnd: string;
  saturdayActive: boolean;
  specialThemeNote?: string;
  seededInitialData?: boolean;
  updatedAt?: Timestamp | null;
  updatedBy: string;
}

export interface SheetsSyncConfig {
  webAppUrl: string;
  syncSecret: string;
  autoSync: boolean;
  spreadsheetName?: string;
  lastSyncAt?: Timestamp | null;
  lastDirection?: 'none' | 'push' | 'pull' | 'merge';
  lastSummary?: string;
  updatedAt?: Timestamp | null;
  updatedBy: string;
}

export interface SyncCounts {
  settings: number;
  classes: number;
  themes: number;
  rewards: number;
  users: number;
  usersAdminGuru?: number;
  usersSiswa?: number;
  usersOrangTua?: number;
  reports: number;
  studentRewards: number;
  notifications: number;
}

