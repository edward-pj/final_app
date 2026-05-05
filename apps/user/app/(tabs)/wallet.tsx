import { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Plus, TrendingUp, Lock, Info, ArrowDownLeft, ArrowUpRight } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../../src/theme';
import { api } from '../../src/api';
import { useAuth } from '../../src/auth';

type Wallet = { balance: number; locked: number; available: number; min_balance_required: number; has_payment_method: boolean; is_withdrawable: boolean };
type Txn = { id: string; type: string; amount: number; description: string; created_at: string; status: string };

export default function WalletScreen() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [w, t] = await Promise.all([
        api.get<Wallet>('/wallet'),
        api.get<Txn[]>('/wallet/transactions'),
      ]);
      setWallet(w);
      setTxns(t);
      refresh();
    } catch (e: any) {
      console.log(e.message);
    }
  }, [refresh]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const below = wallet ? wallet.balance < wallet.min_balance_required : false;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand.primary} />}
        contentContainerStyle={{ paddingBottom: spacing.xxl }}
      >
        <Text style={styles.title}>Wallet</Text>

        <View style={styles.walletCard} testID="wallet-card">
          <View style={styles.walletBg} />
          <Text style={styles.walletLabel}>Total balance</Text>
          <Text style={styles.walletAmt}>₹{wallet?.balance.toFixed(0) || '0'}</Text>

          <View style={styles.walletStats}>
            <View style={styles.walletStatBox}>
              <Lock size={12} color={colors.text.muted} />
              <Text style={styles.walletStatLabel}>Locked</Text>
              <Text style={styles.walletStatVal}>₹{wallet?.locked.toFixed(0) || '0'}</Text>
            </View>
            <View style={styles.walletStatBox}>
              <TrendingUp size={12} color={colors.brand.success} />
              <Text style={styles.walletStatLabel}>Available</Text>
              <Text style={styles.walletStatVal}>₹{wallet?.available.toFixed(0) || '0'}</Text>
            </View>
          </View>

          {below && (
            <View style={styles.warnBanner} testID="wallet-warning">
              <Info size={14} color={colors.brand.warning} />
              <Text style={styles.warnText}>
                Minimum ₹{wallet?.min_balance_required} required to book. Top up to continue.
              </Text>
            </View>
          )}

          <TouchableOpacity testID="topup-btn" style={styles.topupBtn} onPress={() => router.push('/topup')}>
            <Plus size={18} color="#fff" />
            <Text style={styles.topupText}>Add Money</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.noticeCard}>
          <Info size={14} color={colors.brand.primary} />
          <Text style={styles.noticeText}>
            Wallet funds are <Text style={{ fontWeight: '700' }}>non-withdrawable</Text> and can only be used for bookings, extensions, and tips.
          </Text>
        </View>

        <Text style={styles.sectionTitle}>Transactions</Text>

        {txns.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No transactions yet.</Text>
          </View>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg }}>
            {txns.map((t) => (
              <View key={t.id} style={styles.txnRow} testID={`txn-${t.id}`}>
                <View style={[styles.txnIcon, { backgroundColor: t.amount > 0 ? 'rgba(50,215,75,0.15)' : 'rgba(255,69,58,0.15)' }]}>
                  {t.amount > 0 ? (
                    <ArrowDownLeft size={16} color={colors.brand.success} />
                  ) : (
                    <ArrowUpRight size={16} color={colors.brand.error} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.txnDesc} numberOfLines={1}>{t.description}</Text>
                  <Text style={styles.txnDate}>{new Date(t.created_at).toLocaleString()}</Text>
                </View>
                <Text style={[styles.txnAmt, { color: t.amount > 0 ? colors.brand.success : colors.text.primary }]}>
                  {t.amount > 0 ? '+' : ''}₹{Math.abs(t.amount).toFixed(0)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  title: { color: colors.text.primary, fontSize: fontSize.h2, fontWeight: fontWeight.bold, padding: spacing.lg, letterSpacing: -0.5 },
  walletCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.bg.overlay,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    overflow: 'hidden',
    position: 'relative',
  },
  walletBg: {
    position: 'absolute',
    right: -40,
    top: -40,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: colors.brand.primary,
    opacity: 0.1,
  },
  walletLabel: { color: colors.text.secondary, fontSize: fontSize.sm },
  walletAmt: { color: colors.text.primary, fontSize: 42, fontWeight: fontWeight.bold, letterSpacing: -1, marginTop: 4 },
  walletStats: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },
  walletStatBox: {
    flex: 1,
    backgroundColor: colors.bg.elevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    padding: spacing.md,
  },
  walletStatLabel: { color: colors.text.secondary, fontSize: fontSize.xs, marginTop: 4 },
  walletStatVal: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold, marginTop: 2 },
  warnBanner: {
    marginTop: spacing.md,
    backgroundColor: 'rgba(255,159,10,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(255,159,10,0.5)',
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  warnText: { color: colors.brand.warning, fontSize: fontSize.sm, fontWeight: '600', flex: 1 },
  topupBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    backgroundColor: colors.brand.primary, borderRadius: radius.md, paddingVertical: 14, marginTop: spacing.md,
  },
  topupText: { color: '#fff', fontSize: fontSize.body, fontWeight: fontWeight.bold },
  noticeCard: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(0,122,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(0,122,255,0.3)',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  noticeText: { color: colors.text.secondary, fontSize: fontSize.xs, flex: 1, lineHeight: 18 },
  sectionTitle: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  empty: { alignItems: 'center', padding: spacing.xl },
  emptyText: { color: colors.text.muted, fontSize: fontSize.sm },
  txnRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  txnIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  txnDesc: { color: colors.text.primary, fontSize: fontSize.sm, fontWeight: '600' },
  txnDate: { color: colors.text.muted, fontSize: 10, marginTop: 2 },
  txnAmt: { fontSize: fontSize.body, fontWeight: fontWeight.bold },
});
