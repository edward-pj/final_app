import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  User as UserIcon,
  HelpCircle,
  Shield,
  FileText,
  ChevronRight,
  LogOut,
  Bell,
  MessageSquare,
} from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../../src/theme';
import { useAuth } from '../../src/auth';

export default function ProfileScreen() {
  const { user, logout } = useAuth();
  const router = useRouter();

  const onLogout = () => {
    Alert.alert('Log out?', 'You will need to verify OTP again to log back in.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/(auth)/phone');
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}>
        <Text style={styles.title}>Profile</Text>

        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <UserIcon size={28} color={colors.brand.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{user?.name || 'Guest'}</Text>
            <Text style={styles.phone}>{user?.phone}</Text>
          </View>
        </View>

        <Text style={styles.sectionLabel}>Support</Text>
        <Row
          testID="row-disputes"
          icon={<Shield size={18} color={colors.brand.warning} />}
          label="Disputes & Reports"
          onPress={() => router.push('/disputes')}
        />
        <Row
          testID="row-support"
          icon={<HelpCircle size={18} color={colors.brand.primary} />}
          label="Help & Support"
          onPress={() => router.push('/disputes')}
        />
        <Row
          testID="row-notifications"
          icon={<Bell size={18} color={colors.brand.accent} />}
          label="Notifications"
          onPress={() => router.push('/notifications')}
        />

        <Text style={styles.sectionLabel}>About</Text>
        <Row icon={<FileText size={18} color={colors.text.secondary} />} label="Terms of Service" onPress={() => {}} />
        <Row icon={<FileText size={18} color={colors.text.secondary} />} label="Privacy Policy" onPress={() => {}} />
        <Row icon={<MessageSquare size={18} color={colors.text.secondary} />} label="Send feedback" onPress={() => router.push('/disputes')} />

        <TouchableOpacity style={styles.logout} onPress={onLogout} testID="logout-btn">
          <LogOut size={18} color={colors.brand.error} />
          <Text style={styles.logoutText}>Log out</Text>
        </TouchableOpacity>

        <Text style={styles.version}>QueueHero v1.0 · Mumbai</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ icon, label, onPress, testID }: { icon: React.ReactNode; label: string; onPress: () => void; testID?: string }) {
  return (
    <TouchableOpacity testID={testID} style={styles.row} onPress={onPress}>
      <View style={styles.rowIcon}>{icon}</View>
      <Text style={styles.rowText}>{label}</Text>
      <ChevronRight size={16} color={colors.text.muted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  title: { color: colors.text.primary, fontSize: fontSize.h2, fontWeight: fontWeight.bold, letterSpacing: -0.5 },
  profileCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.lg, padding: spacing.lg,
    marginTop: spacing.md,
  },
  avatar: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(0,122,255,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  name: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  phone: { color: colors.text.secondary, fontSize: fontSize.sm, marginTop: 2 },
  sectionLabel: {
    color: colors.text.muted,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.bold,
    letterSpacing: 1,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md,
    marginBottom: spacing.sm,
  },
  rowIcon: {
    width: 34, height: 34, borderRadius: radius.md,
    backgroundColor: colors.bg.overlay,
    alignItems: 'center', justifyContent: 'center',
  },
  rowText: { flex: 1, color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.semibold },
  logout: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    backgroundColor: 'rgba(255,69,58,0.1)',
    borderWidth: 1, borderColor: 'rgba(255,69,58,0.4)',
    borderRadius: radius.md, padding: spacing.md,
    marginTop: spacing.lg,
  },
  logoutText: { color: colors.brand.error, fontSize: fontSize.body, fontWeight: fontWeight.bold },
  version: { color: colors.text.muted, textAlign: 'center', marginTop: spacing.xl, fontSize: fontSize.xs },
});
