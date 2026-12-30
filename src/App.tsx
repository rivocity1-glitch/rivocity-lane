import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, Bell, Check, ChevronRight, Clock, Package, UserRound, History,
  LogIn, RefreshCw, MapPin, LogOut, Mail, Phone, MapPinned, Fingerprint, CalendarDays,
} from "lucide-react";
import { supabase } from "./lib/supabase";
import { ResetPassword } from "./ResetPassword";
import { SessionWorker, Task, PickerProfile } from "./types";
import { PushNotificationButton } from "./app/components/PushNotificationButton";
import { Notifications as NotificationsInbox } from "./app/components/Notifications";
import { registerWebPushForCurrentUser, unregisterWebPushForCurrentUser } from "./lib/webPushNotifications";

type Tab = "picks" | "history" | "notifications" | "profile";
type PickerOrder = { id: string; orderNumber: string; status: string; claimedAt: string | null; claimedWorkerId: string | null; tasks: Task[] };
type RegistrationDetails = { address: string | null; createdAt: string | null };
const emptyRegistrationDetails: RegistrationDetails = { address: null, createdAt: null };


type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

let pendingPickerInstallPrompt: BeforeInstallPromptEvent | null = null;
const ensuredVendorPickerLinks = new Set<string>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    pendingPickerInstallPrompt = event as BeforeInstallPromptEvent;
    window.dispatchEvent(new Event("rivocity:installprompt"));
  });
}


type InstallPlatform = "android" | "ios" | "desktop";

function getInstallPlatform(): InstallPlatform {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || navigator.userAgent;
  if (/android/i.test(platform)) return "android";
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
  return "desktop";
}

function isStandaloneDisplay() {
  return window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function InstallAppCard() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(() => pendingPickerInstallPrompt);
  const [showHelp, setShowHelp] = useState(false);
  const [installed, setInstalled] = useState(isStandaloneDisplay);
  const platform = getInstallPlatform();

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      pendingPickerInstallPrompt = event as BeforeInstallPromptEvent;
      setInstallEvent(pendingPickerInstallPrompt);
    };
    const onPromptAvailable = () => setInstallEvent(pendingPickerInstallPrompt);
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvent(null);
      pendingPickerInstallPrompt = null;
      setShowHelp(false);
    };
    const media = window.matchMedia("(display-mode: standalone)");
    const onDisplayChange = () => setInstalled(isStandaloneDisplay());
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("rivocity:installprompt", onPromptAvailable);
    window.addEventListener("appinstalled", onInstalled);
    media.addEventListener?.("change", onDisplayChange);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("rivocity:installprompt", onPromptAvailable);
      window.removeEventListener("appinstalled", onInstalled);
      media.removeEventListener?.("change", onDisplayChange);
    };
  }, []);

  if (installed) return null;

  const install = async () => {
    if (installEvent) {
      try {
        await installEvent.prompt();
        const choice = await installEvent.userChoice;
        setInstallEvent(null);
        pendingPickerInstallPrompt = null;
        if (choice.outcome === "accepted") return;
      } catch (error) {
        console.warn("Native PWA install prompt failed:", error);
      }
    }
    setShowHelp(true);
  };

  return (
    <>
      <button type="button" onClick={() => void install()} aria-label="Install RivoCity Picker" title="Install RivoCity Picker"
        className="fixed right-4 top-4 z-50 flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 shadow-md hover:bg-emerald-100">
        <DownloadIcon />
      </button>
      {showHelp ? (
        <div role="dialog" aria-modal="true" aria-label="Install RivoCity Picker" className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-black text-slate-900">Install RivoCity Picker</h2>
            <p className="mt-2 text-sm text-slate-600">Add Picker to your device for an app-like experience.</p>
            {platform === "ios" ? (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
                <li>Open this page in Safari.</li><li>Tap Share, then <strong>Add to Home Screen</strong>.</li><li>Tap <strong>Add</strong>.</li>
              </ol>
            ) : platform === "android" ? (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
                <li>Open this page in Chrome.</li><li>Open the three-dot menu.</li><li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
              </ol>
            ) : (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
                <li>Open the Chrome or Edge menu.</li><li>Select <strong>Install RivoCity Picker</strong> or <strong>Apps → Install this site as an app</strong>.</li>
              </ol>
            )}
            <button type="button" onClick={() => setShowHelp(false)} className="mt-4 w-full rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white">Got it</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function DownloadIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3v11m0 0 4-4m-4 4-4-4M5 17v3h14v-3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}


export default function App() {
  const isRecoveryRoute = () =>
    window.location.pathname === "/reset-password" ||
    window.location.hash.includes("type=recovery");

  const [inResetPassword, setInResetPassword] = useState<boolean>(() => isRecoveryRoute());
  const [startLoginInForgotMode, setStartLoginInForgotMode] = useState(false);
  const [profile, setProfile] = useState<PickerProfile | null>(null);
  const [worker, setWorker] = useState<SessionWorker | null>(null);
  const [orders, setOrders] = useState<PickerOrder[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [historyTasks, setHistoryTasks] = useState<Task[]>([]);
  const [registrationDetails, setRegistrationDetails] = useState<RegistrationDetails>(emptyRegistrationDetails);
  const [laneName, setLaneName] = useState<string | null>(null);
  const [assignedVendor, setAssignedVendor] = useState<{ name: string | null; area: string | null }>({ name: null, area: null });
  const [tab, setTab] = useState<Tab>("picks");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  const load = useCallback(async (showLoading = false) => {
    if (showLoading) setRefreshing(true);
    setError(null);
    try {
      // A missing session is the normal signed-out state, not a load error.
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const user = session?.user ?? null;
      if (!user) {
        setProfile(null); setWorker(null); setOrders([]); setTasks([]); setHistoryTasks([]);
        setLaneName(null); setAssignedVendor({ name: null, area: null });
        setRegistrationDetails(emptyRegistrationDetails); setLoading(false);
        return;
      }

      const { data: p, error: profileError } = await supabase
        .from("picker_profiles")
        .select("id,auth_user_id,picker_login_id,email,full_name,phone,city,locality,pincode,latitude,longitude,availability_status,application_status,registration_source,created_by_vendor_id")
        .eq("auth_user_id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!p) {
        await supabase.auth.signOut();
        setProfile(null); setWorker(null); setOrders([]); setTasks([]); setHistoryTasks([]);
        setLaneName(null); setAssignedVendor({ name: null, area: null }); setLoading(false);
        setError("Your Picker profile could not be found. Please contact RivoCity support.");
        return;
      }

      const metadata = user.user_metadata || {};
      const nextProfile: PickerProfile = {
        id: p.id, authUserId: p.auth_user_id,
        pickerLoginId: p.picker_login_id || metadata.picker_login_id || "",
        email: p.email || user.email || "",
        fullName: p.full_name || metadata.full_name || "",
        phone: p.phone || metadata.phone || "",
        city: p.city || metadata.city || "",
        locality: p.locality || metadata.locality || null,
        pincode: p.pincode || metadata.pincode || null,
        latitude: p.latitude ?? metadata.latitude ?? null,
        longitude: p.longitude ?? metadata.longitude ?? null,
        availabilityStatus: p.availability_status,
        applicationStatus: p.application_status,
      };
      setProfile(nextProfile);
      setRegistrationDetails({
        address: typeof metadata.address === "string" ? metadata.address : null,
        createdAt: typeof user.created_at === "string" ? user.created_at : null,
      });

      // Vendor-created Pickers are permanently tied to their creating vendor.
      // Reconcile a missing/inactive worker link on login through the secure RPC.
      if (p.application_status === "approved"
          && p.registration_source === "vendor"
          && p.created_by_vendor_id
          && !ensuredVendorPickerLinks.has(user.id)) {
        const { error: linkError } = await supabase.rpc("ensure_picker_vendor_link");
        if (linkError) throw linkError;
        ensuredVendorPickerLinks.add(user.id);
      }

      const workerQuery = supabase
        .from("vendor_workers")
        .select("id,vendor_id,auth_user_id,worker_name")
        .eq("auth_user_id", user.id)
        .eq("status", "active");
      const scopedWorkerQuery = p.registration_source === "vendor" && p.created_by_vendor_id
        ? workerQuery.eq("vendor_id", p.created_by_vendor_id)
        : workerQuery;
      const { data: workerRow, error: workerError } = await scopedWorkerQuery.maybeSingle();
      if (workerError) throw workerError;
      if (!workerRow) {
        setWorker(null); setOrders([]); setTasks([]); setHistoryTasks([]); setLaneName(null);
        setAssignedVendor({ name: null, area: null });
        if (p.application_status === "approved") {
          setError(
            p.registration_source === "vendor" && p.created_by_vendor_id
              ? "Your creating vendor has deactivated this Picker account. Ask the vendor to reactivate it."
              : "This Picker account is not assigned to an active vendor yet. Contact RivoCity support."
          );
        }
        setLoading(false);
        return;
      }

      setWorker({ id: workerRow.id, vendorId: workerRow.vendor_id, authUserId: workerRow.auth_user_id, name: workerRow.worker_name });
      const { data: vendorRow, error: vendorError } = await supabase
        .from("vendors")
        .select("id,shop_name,auth_user_id")
        .eq("id", workerRow.vendor_id)
        .maybeSingle();
      if (vendorError) console.warn("Vendor name could not be loaded:", vendorError);

      const { data: vendorProfileRow, error: vendorProfileError } = await supabase
        .from("vendor_profiles")
        .select("store_name,city,address_line1,address_line2")
        .eq("vendor_id", workerRow.vendor_id)
        .maybeSingle();
      if (vendorProfileError) console.warn("Vendor area could not be loaded:", vendorProfileError);

      setAssignedVendor({
        name: vendorProfileRow?.store_name || vendorRow?.shop_name || null,
        area: [vendorProfileRow?.address_line1, vendorProfileRow?.address_line2, vendorProfileRow?.city]
          .filter(Boolean).join(", ") || null,
      });

      // Active queue includes 'prepared' so Pickers can explicitly confirm packing
      // after finishing picking (picking complete does NOT auto-pack).
      const { data: orderRows, error: ordersError } = await supabase
        .from("orders")
        .select("id,order_number,order_status,picker_worker_id,picker_claimed_at,created_at")
        .eq("vendor_id", workerRow.vendor_id)
        .in("order_status", ["accepted", "preparing", "prepared"])
        .order("created_at", { ascending: true });
      if (ordersError) throw ordersError;
      const activeOrders = orderRows || [];
      const activeOrderIds = activeOrders.map((order: any) => order.id);

      const { data: activeItemRows, error: activeItemsError } = activeOrderIds.length
        ? await supabase.from("order_items").select("id,order_id,product_id,product_name,loose_quantity,quantity_unit").in("order_id", activeOrderIds)
        : { data: [], error: null };
      if (activeItemsError) throw activeItemsError;
      const activeItemIds = (activeItemRows || []).map((item: any) => item.id);

      const { data: activeTaskRows, error: activeTasksError } = activeItemIds.length
        ? await supabase.from("order_item_picking_tasks")
            .select("id,order_item_id,worker_id,quantity,status,resolution_note,resolved_by_role,assigned_at,picked_at,vendor_id")
            .eq("vendor_id", workerRow.vendor_id).in("order_item_id", activeItemIds)
        : { data: [], error: null };
      if (activeTasksError) throw activeTasksError;

      const activeItemsById = new Map<string, any>();
      (activeItemRows || []).forEach((item: any) => activeItemsById.set(item.id, item));
      const activeOrdersById = new Map<string, any>();
      activeOrders.forEach((order: any) => activeOrdersById.set(order.id, order));

      const productIds = Array.from(new Set((activeItemRows || []).map((item: any) => item.product_id).filter(Boolean)));
      const { data: locations, error: locationsError } = productIds.length
        ? await supabase.from("product_storage_locations").select("product_id,vendor_lanes(lane_name),vendor_racks(rack_name)").in("product_id", productIds)
        : { data: [], error: null };
      if (locationsError) console.warn("Optional product locations could not be loaded:", locationsError);

      const locationByProduct = new Map<string, any>();
      (locations || []).forEach((location: any) => locationByProduct.set(location.product_id, location));
      const mappedActiveTasks: Task[] = (activeTaskRows || []).map((row: any) => {
        const item = activeItemsById.get(row.order_item_id);
        const order = item ? activeOrdersById.get(item.order_id) : null;
        const location = locationByProduct.get(item?.product_id);
        return {
          id: row.id, orderItemId: row.order_item_id, workerId: row.worker_id || "",
          orderNumber: order?.order_number || "—", productName: item?.product_name || "Product Item",
          productId: item?.product_id || "", looseQuantity: item?.loose_quantity == null ? null : Number(item.loose_quantity), quantityUnit: item?.quantity_unit || null, laneName: location?.vendor_lanes?.lane_name || null,
          rackName: location?.vendor_racks?.rack_name || null, quantity: Number(row.quantity || 0),
          status: row.status === "picked" ? "picked" : row.status === "unavailable" ? "unavailable" : "assigned",
          resolutionNote: row.resolution_note || null,
          resolvedByRole: row.resolved_by_role || null,
          assignedAt: row.assigned_at || "", completedAt: row.picked_at || "",
        };
      });
      setTasks(mappedActiveTasks);
      setOrders(activeOrders.map((order: any) => ({
        id: order.id, orderNumber: order.order_number || "—", status: order.order_status,
        claimedAt: order.picker_worker_id === workerRow.id ? order.picker_claimed_at || null : null,
        claimedWorkerId: order.picker_worker_id || null,
        tasks: mappedActiveTasks.filter(task => activeItemsById.get(task.orderItemId)?.order_id === order.id),
      })));

      // History must query all picked tasks independently of the active order status.
      const { data: historyRows, error: historyError } = await supabase
        .from("order_item_picking_tasks")
        .select("id,order_item_id,worker_id,quantity,status,assigned_at,picked_at,vendor_id")
        .eq("vendor_id", workerRow.vendor_id).eq("worker_id", workerRow.id).eq("status", "picked")
        .order("picked_at", { ascending: false }).limit(300);
      if (historyError) throw historyError;
      const historicTasks = historyRows || [];
      const historyItemIds = Array.from(new Set(historicTasks.map((row: any) => row.order_item_id)));
      const { data: historyItemRows, error: historyItemsError } = historyItemIds.length
        ? await supabase.from("order_items").select("id,order_id,product_id,product_name,loose_quantity,quantity_unit").in("id", historyItemIds)
        : { data: [], error: null };
      if (historyItemsError) throw historyItemsError;

      const historyItemById = new Map<string, any>();
      (historyItemRows || []).forEach((item: any) => historyItemById.set(item.id, item));
      const historyOrderIds = Array.from(new Set((historyItemRows || []).map((item: any) => item.order_id).filter(Boolean)));
      const { data: historyOrderRows, error: historyOrdersError } = historyOrderIds.length
        ? await supabase.from("orders").select("id,order_number").eq("vendor_id", workerRow.vendor_id).in("id", historyOrderIds)
        : { data: [], error: null };
      if (historyOrdersError) throw historyOrdersError;
      const historyOrderById = new Map<string, any>();
      (historyOrderRows || []).forEach((order: any) => historyOrderById.set(order.id, order));

      const mappedHistoryTasks: Task[] = historicTasks.map((row: any) => {
        const item = historyItemById.get(row.order_item_id);
        const order = item ? historyOrderById.get(item.order_id) : null;
        return {
          id: row.id, orderItemId: row.order_item_id, workerId: row.worker_id || "",
          orderNumber: order?.order_number || "—", productName: item?.product_name || "Product Item",
          productId: item?.product_id || "", looseQuantity: item?.loose_quantity == null ? null : Number(item.loose_quantity), quantityUnit: item?.quantity_unit || null, laneName: null, rackName: null,
          quantity: Number(row.quantity || 0), status: "picked" as const,
          assignedAt: row.assigned_at || "", completedAt: row.picked_at || "",
        };
      });
      setHistoryTasks(mappedHistoryTasks);

      const { data: laneAssignment, error: laneError } = await supabase
        .from("vendor_lane_picker_assignments").select("vendor_lanes(lane_name)")
        .eq("worker_id", workerRow.id).eq("status", "active")
        .order("assigned_at", { ascending: false }).limit(1).maybeSingle();
      if (laneError) console.warn("Optional lane assignment could not be loaded:", laneError);
      setLaneName((laneAssignment as any)?.vendor_lanes?.lane_name || null);
    } catch (loadError: any) {
      console.error("Picker load failed:", loadError);
      setError(loadError?.message || "Failed to load Picker.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (isRecoveryRoute()) {
      setInResetPassword(true);
      setLoading(false);
    } else {
      void load();
    }
    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setInResetPassword(true);
        setLoading(false);
        return;
      }
      if (isRecoveryRoute()) return;
      window.setTimeout(() => void load(), 0);
    });
    return () => authListener.subscription.unsubscribe();
  }, [load]);

  useEffect(() => {
    if (!profile?.authUserId || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    void registerWebPushForCurrentUser("lane").catch((pushError) => {
      console.warn("Picker Web Push token registration failed:", pushError);
    });
  }, [profile?.authUserId]);

  useEffect(() => {
    if (!worker) return;
    const channel = supabase.channel("picker-updates-" + worker.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: "vendor_id=eq." + worker.vendorId }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "order_item_picking_tasks", filter: "vendor_id=eq." + worker.vendorId }, () => void load())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [worker?.id, worker?.vendorId, load]);

  const availableOrders = useMemo(() => orders.filter(order =>
    !order.claimedWorkerId
    && ["accepted", "preparing"].includes(String(order.status || "").toLowerCase())
    && order.tasks.some(task => task.status === "assigned")
    && order.tasks.every(task => task.status !== "assigned" || !task.workerId || task.workerId === worker?.id)
  ), [orders, worker?.id]);
  // Keep claimed orders visible through 'prepared' until packing is explicitly confirmed.
  const myOrders = useMemo(() => orders.filter(order =>
    order.claimedWorkerId === worker?.id
    && ["accepted", "preparing", "prepared"].includes(String(order.status || "").toLowerCase())
  ), [orders, worker?.id]);
  const completedCount = historyTasks.reduce((total, task) => total + task.quantity, 0);
  const ordersWorked = new Set(historyTasks.map(task => task.orderNumber)).size;

  function goBack() { setError(null); setTab("picks"); }

  async function claimOrder(orderId: string) {
    if (!worker) return;
    setError(null);
    const { data, error: claimError } = await supabase.rpc("claim_picker_order", { p_order_id: orderId, p_worker_id: worker.id });
    if (claimError) { setError(claimError.message); return; }
    if (data !== true) { await load(); setError("This order was already claimed by another Picker."); return; }
    await load();
  }

  async function markPicked(taskId: string) {
    if (!worker) { setError("Picker worker is not active."); return; }
    const task = tasks.find(item => item.id === taskId);
    if (!task) { await load(); setError("Picking task was refreshed. Please try again."); return; }
    const order = orders.find(item => item.tasks.some(candidate => candidate.id === taskId));
    if (!order) { await load(); setError("Order context is unavailable. Please refresh and retry."); return; }

    const { data: picked, error: pickError } = await supabase.rpc(
      "mark_picker_task_picked",
      { p_task_id: taskId }
    );
    if (pickError) { setError(pickError.message); return; }
    if (picked !== true) {
      await load();
      setError("This item is already picked or the order is assigned to another Picker.");
      return;
    }
    await load();
  }

  async function markUnavailable(taskId: string, reason: string) {
    if (!worker) { setError("Picker worker is not active."); return; }
    const trimmed = reason.trim();
    if (!trimmed) { setError("Please enter a short reason (e.g., Out of stock)."); return; }
    setError(null);
    const { data: ok, error: resolveError } = await supabase.rpc(
      "resolve_picker_task_unavailable",
      { p_task_id: taskId, p_reason: trimmed }
    );
    if (resolveError) { setError(resolveError.message); return; }
    if (ok !== true) {
      await load();
      setError("Could not mark this item unavailable. Refresh and check order status.");
      return;
    }
    // Resolve immediately in the UI; refresh the full queue in the background.
    setTasks(current => current.map(item => item.id === taskId
      ? { ...item, status: "unavailable", resolutionNote: trimmed }
      : item));
    setOrders(current => current.map(order => ({
      ...order,
      tasks: order.tasks.map(item => item.id === taskId
        ? { ...item, status: "unavailable", resolutionNote: trimmed }
        : item),
    })));
    void load();
  }

  async function confirmPacked(orderId: string) {
    if (!worker) { setError("Picker worker is not active."); return; }
    setError(null);
    const { error: packError } = await supabase.rpc("confirm_order_packed", { p_order_id: orderId });
    if (packError) { setError(packError.message); return; }
    await load();
  }

  async function setAvailability(next: "available" | "offline") {
    if (!profile) return;
    setError(null);
    const { error: updateError } = await supabase.from("picker_profiles")
      .update({ availability_status: next, updated_at: new Date().toISOString() })
      .eq("id", profile.id).eq("auth_user_id", profile.authUserId);
    if (updateError) { setError(updateError.message); return; }
    setProfile({ ...profile, availabilityStatus: next });
  }

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setSigningIn(true);
    setError(null);

    const pickerId = email.trim().toUpperCase();
    if (!/^PC-[0-9]{4}$/.test(pickerId) || !password) {
      setError("Enter your Picker ID (for example, PC-1234) and password.");
      setSigningIn(false);
      return;
    }

    try {
      // Resolve the canonical Picker ID through the database RPC, then authenticate with Supabase Auth.
      const { data: loginEmail, error: lookupError } = await supabase.rpc("get_picker_login_email", {
        p_picker_login_id: pickerId,
      });
      if (lookupError) throw lookupError;
      if (typeof loginEmail !== "string" || !loginEmail.trim()) {
        setError("Picker ID or password is incorrect. Check your details or contact RivoCity support.");
        return;
      }

      let result = await supabase.auth.signInWithPassword({ email: loginEmail.trim().toLowerCase(), password });
      // Backward compatibility for existing Picker accounts created with the old Rivo@ + PIN format.
      if (result.error && /^[0-9]{4}$/.test(password)) {
        result = await supabase.auth.signInWithPassword({ email: loginEmail.trim().toLowerCase(), password: "Rivo@" + password });
      }
      if (result.error) setError("Picker ID or password is incorrect.");
    } catch (loginError: any) {
      setError(loginError?.message || "Unable to connect. Check your internet connection and try again.");
    } finally {
      setSigningIn(false);
    }
  }

  async function signOut() {
    try {
      await unregisterWebPushForCurrentUser("lane");
    } catch (pushCleanupError) {
      console.warn("Picker push-token cleanup failed:", pushCleanupError);
    }
    await supabase.auth.signOut();
    setProfile(null); setWorker(null); setOrders([]); setTasks([]); setHistoryTasks([]);
    setLaneName(null); setAssignedVendor({ name: null, area: null });
    setRegistrationDetails(emptyRegistrationDetails); setTab("picks");
    setError(null);
  }

  if (inResetPassword) {
    return (
      <ResetPassword
        onComplete={() => {
          setStartLoginInForgotMode(false);
          setInResetPassword(false);
          setProfile(null);
          window.history.replaceState({}, "", "/");
        }}
        onRequestNewLink={() => {
          setStartLoginInForgotMode(true);
          setInResetPassword(false);
          setProfile(null);
          window.history.replaceState({}, "", "/");
        }}
      />
    );
  }

  if (loading) return <div className="app-viewport flex items-center justify-center px-4 text-center text-sm font-bold text-slate-500">Loading RivoCity Picker…</div>;
  if (!profile) return <RegisterOrLogin email={email} password={password} setEmail={setEmail} setPassword={setPassword} onSignIn={signIn} signingIn={signingIn} error={error} initialForgotMode={startLoginInForgotMode} />;

  const applicationPending = profile.applicationStatus !== "approved";
  const waitingForVendor = profile.applicationStatus === "approved" && !worker;
  return (
    <div className="app-viewport picker-app-shell text-slate-900">
      <PushNotificationButton appId="lane" />
      <header className="app-header picker-app-header sticky top-0 z-20 border-b border-slate-200/80 bg-white/95">
        <div className="mx-auto flex h-[4.25rem] w-full max-w-2xl items-center gap-3 px-4 sm:px-6">
          {tab !== "picks" && !applicationPending ? <button type="button" onClick={goBack} aria-label="Back to orders" className="picker-action-button touch-target flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"><ArrowLeft size={20} /></button> : null}
          <div className="min-w-0 flex-1">
            <div className="truncate text-xl font-black tracking-tight text-slate-950">{assignedVendor.name || "RivoCity"} <span className="text-emerald-600">Picker</span></div>
            <div className="mt-0.5 truncate text-[10px] font-bold tracking-[0.16em] text-slate-400">{assignedVendor.name ? "YOUR WORKPLACE" : "PICKING WORKSPACE"}</div>
          </div>
          {!applicationPending ? (
            <button
              type="button"
              onClick={() => setTab("profile")}
              className="picker-action-button flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 shadow-sm transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800"
              aria-label="Open profile"
              title="Open profile"
            >
              <UserRound size={17} />
              <span>Profile</span>
            </button>
          ) : null}
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl px-4 py-5 pb-36 sm:px-6 sm:py-7 sm:pb-36">
        {error ? <div role="alert" className="picker-action-button mb-4 break-words rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}
        {applicationPending || (waitingForVendor && tab !== "notifications") ? <ApplicationState profile={profile} workerAssigned={Boolean(worker)} detail={error} /> : <>
          {tab === "picks" ? <Picks worker={worker} availableOrders={availableOrders} myOrders={myOrders} laneName={laneName} onClaim={claimOrder} onPick={markPicked} onUnavailable={markUnavailable} onPack={confirmPacked} /> : null}
          {tab === "history" ? <HistoryView tasks={historyTasks} completedCount={completedCount} refreshing={refreshing} onRefresh={() => void load(true)} /> : null}
          {tab === "notifications" ? <NotificationsInbox profileId={profile.id} workerId={worker?.id || null} /> : null}
          {tab === "profile" ? <Profile profile={profile} assignedVendor={assignedVendor} registrationDetails={registrationDetails} itemsPicked={completedCount} ordersWorked={ordersWorked} onAvailability={setAvailability} onRefresh={() => void load(true)} onSignOut={signOut} refreshing={refreshing} /> : null}
        </>}
      </main>
      {!applicationPending ? <nav aria-label="Main navigation" className="bottom-navigation fixed inset-x-0 bottom-0 z-30 border-t bg-white">
        <div className="mx-auto grid h-16 w-full max-w-2xl grid-cols-4 px-2">
          <NavButton active={tab === "picks"} icon={<Package size={19} />} label="Orders" onClick={() => setTab("picks")} />
          <NavButton active={tab === "history"} icon={<History size={19} />} label="History" onClick={() => setTab("history")} />
          <NavButton active={tab === "notifications"} icon={<Bell size={19} />} label="Alerts" onClick={() => setTab("notifications")} />
          <NavButton active={tab === "profile"} icon={<UserRound size={19} />} label="Profile" onClick={() => setTab("profile")} />
        </div>
      </nav> : null}
    </div>
  );
}



function Picks({ worker, availableOrders, myOrders, laneName, onClaim, onPick, onUnavailable, onPack }: {
  worker: SessionWorker | null; availableOrders: PickerOrder[]; myOrders: PickerOrder[]; laneName: string | null;
  onClaim: (id: string) => void; onPick: (id: string) => void; onUnavailable: (id: string, reason: string) => void; onPack: (id: string) => void;
}) {
  return <section className="space-y-5">
    <div><p className="text-sm text-slate-500">Order queue</p><h1 className="break-words text-2xl font-black">{worker?.name || "RivoCity Picker"}</h1>
      <p className="mt-1 text-sm text-slate-500">{myOrders.length ? "Finish picking and confirm packing before claiming another order." : "Claim one complete order, pick every item, then confirm packing."}</p>
      {laneName ? <p className="mt-1 text-xs font-bold text-emerald-700">Usual Lane: {laneName}</p> : null}
    </div>
    {myOrders.length > 0 ? <div className="space-y-4"><div className="text-xs font-black uppercase tracking-wider text-emerald-700">My current order</div>
      {myOrders.map(order => <OrderCard key={order.id} order={order} claimed onClaim={onClaim} onPick={onPick} onUnavailable={onUnavailable} onPack={onPack} />)}
    </div> : <div className="space-y-4"><div className="text-xs font-black uppercase tracking-wider text-slate-500">Available orders</div>
      {availableOrders.length ? availableOrders.map(order => <OrderCard key={order.id} order={order} claimed={false} onClaim={onClaim} onPick={onPick} onUnavailable={onUnavailable} onPack={onPack} />) :
        <div className="picker-action-button rounded-2xl border bg-white p-6 text-center text-sm text-slate-500">No complete orders are waiting for a Picker.</div>}
    </div>}
  </section>;
}

function OrderCard({ order, claimed, onClaim, onPick, onUnavailable, onPack }: {
  order: PickerOrder; claimed: boolean; onClaim: (id: string) => void; onPick: (id: string) => void;
  onUnavailable: (id: string, reason: string) => void; onPack: (id: string) => void;
}) {
  const [unavailableTaskId, setUnavailableTaskId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [customReason, setCustomReason] = useState("");
  const [packing, setPacking] = useState(false);

  const remaining = order.tasks.filter(task => task.status === "assigned").length;
  const done = order.tasks.length - remaining;
  const readyToPack = order.tasks.length > 0 && remaining === 0;

  return <article className="picker-action-button min-w-0 rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
    <div className="flex items-start justify-between gap-3"><div className="min-w-0">
      <div className="break-words text-xs font-black uppercase text-emerald-700">Order {order.orderNumber}</div>
      <h2 className="mt-1 text-lg font-black">{readyToPack ? "Ready to pack" : "Pick complete order"}</h2>
      <p className="mt-1 text-sm text-slate-500">{done}/{order.tasks.length} items resolved</p>
    </div><div className={`picker-action-button shrink-0 rounded-full px-2.5 py-1 text-[10px] font-black uppercase ${readyToPack ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{order.status}</div></div>
    {!claimed ? <button type="button" onClick={() => onClaim(order.id)} className="picker-action-button touch-button mt-4 w-full rounded-xl bg-emerald-600 py-3.5 font-black text-white hover:bg-emerald-700">Claim This Order <ChevronRight size={18} className="ml-1 inline" /></button> :
      <div className="mt-4 space-y-2">{order.tasks.map(task => <div id={"picker-task-" + task.id} key={task.id} className="picker-action-button min-w-0 rounded-xl border bg-slate-50 p-3">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0 flex-1">
          <p className="break-words font-bold">{task.productName}</p>
          <p className="mt-1 text-xs text-slate-500">{task.looseQuantity !== null && task.looseQuantity !== undefined ? "Pick measured quantity:" : "Quantity:"} <b className="text-slate-900">{task.looseQuantity !== null && task.looseQuantity !== undefined ? `${task.looseQuantity} ${task.quantityUnit || ""}`.trim() : task.quantity}</b></p>
          {task.laneName || task.rackName ? <p className="mt-1 break-words text-xs font-bold text-emerald-700">Location: {task.laneName || "Store"}{task.rackName ? " → " + task.rackName : ""}</p> : <p className="mt-1 text-xs text-slate-500">No shelf location configured.</p>}
          {task.status === "unavailable" ? <p className="mt-1 text-xs font-semibold text-amber-700">Unavailable{task.resolutionNote ? `: ${task.resolutionNote}` : ""}</p> : null}
        </div>{task.status === "picked" ? <Check className="shrink-0 text-emerald-600" size={20} /> : task.status === "unavailable" ? <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">N/A</span> : <Clock className="shrink-0 text-slate-300" size={20} />}</div>
        {task.status === "assigned" ? (
          unavailableTaskId === task.id ? (
            <div className="mt-3 space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                Reason for unavailability
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-amber-300 bg-white px-3 py-3 text-sm text-slate-900"
                >
                  <option value="">Select a reason</option>
                  <option value="Out of stock">Out of stock</option>
                  <option value="Damaged / Breakage">Damaged / Breakage</option>
                  <option value="Expired">Expired</option>
                  <option value="Missing item">Missing item</option>
                  <option value="Shelf discrepancy">Shelf discrepancy</option>
                  <option value="Other">Other</option>
                </select>
              </label>
              {reason === "Other" ? (
                <input
                  type="text"
                  aria-label="Other unavailability reason"
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  placeholder="Enter the reason"
                  className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              ) : null}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!reason.trim() || (reason === "Other" && !customReason.trim())) return;
                    onUnavailable(task.id, reason === "Other" ? "Other: " + customReason.trim() : reason);
                    setReason("");
                    setCustomReason("");
                    setUnavailableTaskId(null);
                  }}
                  disabled={!reason.trim() || (reason === "Other" && !customReason.trim())}
                  className="flex-1 rounded-xl bg-amber-500 py-2.5 text-xs font-black text-white disabled:opacity-50"
                >
                  Confirm Unavailable
                </button>
                <button
                  type="button"
                  onClick={() => { setUnavailableTaskId(null); setReason(""); }}
                  className="rounded-xl border px-3 py-2.5 text-xs font-bold text-slate-600"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => onPick(task.id)} className="picker-action-button touch-button flex-1 rounded-xl bg-emerald-600 py-3 font-black text-white hover:bg-emerald-700">Mark Picked <ChevronRight size={17} className="ml-1 inline" /></button>
              <button type="button" onClick={() => setUnavailableTaskId(task.id)} className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-xs font-bold text-amber-800 hover:bg-amber-100">Unavailable</button>
            </div>
          )
        ) : null}
      </div>)}
      {readyToPack ? (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <p className="text-xs font-bold text-emerald-800">All items resolved — order is marked Prepared.</p>
          <p className="mt-0.5 text-[11px] text-emerald-700">Confirm packing only after all items are physically packed and sealed.</p>
          <button
            type="button"
            disabled={packing}
            onClick={() => {
              setPacking(true);
              Promise.resolve(onPack(order.id)).finally(() => setPacking(false));
            }}
            className="picker-action-button touch-button mt-3 w-full rounded-xl bg-[#0D0D0D] py-3 font-black text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {packing ? "Confirming…" : "Confirm Order Packed"}
          </button>
        </div>
      ) : null}
      </div>}
  </article>;
}

function RegisterOrLogin({ email, password, setEmail, setPassword, onSignIn, signingIn, error, initialForgotMode = false }: {
  email: string; password: string; setEmail: (value: string) => void;
  setPassword: (value: string) => void; onSignIn: (event: React.FormEvent) => void; signingIn: boolean; error: string | null;
  initialForgotMode?: boolean;
}) {
  const [mode, setMode] = useState<"login" | "register" | "forgot">(initialForgotMode ? "forgot" : "login");
  const [forgotPickerId, setForgotPickerId] = useState("");
  const [forgotCooldown, setForgotCooldown] = useState(0);
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [city, setCity] = useState("");
  const [locality, setLocality] = useState(""); const [address, setAddress] = useState(""); const [pincode, setPincode] = useState("");
  const [lat, setLat] = useState<number | null>(null); const [lng, setLng] = useState<number | null>(null);
  const [message, setMessage] = useState(""); const [localError, setLocalError] = useState(""); const [submitting, setSubmitting] = useState(false);
  const [showRegistrationReminder, setShowRegistrationReminder] = useState(false);

  useEffect(() => {
    if (forgotCooldown <= 0) return;
    const timer = window.setTimeout(() => setForgotCooldown((prev) => prev - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [forgotCooldown]);

  const requestPickerReset = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setMessage("");
    setLocalError("");
    if (submitting || forgotCooldown > 0) return;

    const cleanId = forgotPickerId.trim().toUpperCase();
    if (!/^PC-[0-9]{4}$/.test(cleanId)) {
      setLocalError("Enter a valid Picker ID in the format PC-1234.");
      return;
    }

    setSubmitting(true);
    try {
      // Server-side lookup via dedicated Edge Function so registered emails and Picker ID existence
      // are NEVER exposed to unauthenticated clients. Does not weaken get_picker_login_email permissions.
      const { error: fnError } = await supabase.functions.invoke("picker-password-recovery", {
        body: {
          picker_login_id: cleanId,
          redirect_to: `${window.location.origin}/reset-password`,
        },
      });

      if (fnError) {
        const msg = String(fnError.message || "");
        if (/not found|404|failed to send a request to the edge function/i.test(msg)) {
          setLocalError(
            "Self-service Picker ID password recovery requires the server-side picker-password-recovery function to be deployed. Please ask your vendor or RivoCity support to help reset your password."
          );
          return;
        }
        if (/rate limit|too many/i.test(msg)) {
          setLocalError("Too many requests. Please wait a minute before trying again.");
          return;
        }
      }

      // Generic non-enumerating success message.
      setMessage("If an account exists for these details, you'll receive a password reset email.");
      setForgotCooldown(60);
    } catch {
      setLocalError("Unable to reach the recovery service right now. Please try again or contact RivoCity support.");
    } finally {
      setSubmitting(false);
    }
  };

  const register = async (event: React.FormEvent) => {
    event.preventDefault(); setMessage(""); setLocalError(""); setShowRegistrationReminder(false);
    if (!name.trim() || !phone.trim() || !city.trim() || !email.trim()) { setLocalError("Fill all required fields."); return; }
    if (!/^[0-9]{10}$/.test(phone)) { setLocalError("Mobile number must be exactly 10 digits."); return; }
    if (!/^[0-9]{4}$/.test(password)) { setLocalError("Choose a 4-digit PIN for new registrations."); return; }
    if (pincode && !/^[0-9]{6}$/.test(pincode)) { setLocalError("Pincode must be exactly 6 digits."); return; }
    setSubmitting(true);
    try {
      const { data, error: signupError } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(), password: "Rivo@" + password,
        options: { data: { picker_role: "picker", registration_source: "pwa", full_name: name.trim(), phone: phone.trim(),
          city: city.trim(), locality: locality.trim() || null, address: address.trim() || null,
          pincode: pincode.trim() || null, latitude: lat, longitude: lng } },
      });
      if (signupError) {
        if (signupError.status === 422 || /already registered|user already registered/i.test(signupError.message || "")) {
          // Do not query or reveal an existing account's Picker ID from the public client.
          setMode("login");
          setMessage("This email may already be registered. Sign in using your Picker ID and password.");
          return;
        }
        setLocalError(signupError.message); return;
      }
      const generatedId = data.user?.user_metadata?.picker_login_id;
      if (!generatedId) {
        setLocalError("Your Auth account was created, but a Picker ID was not returned. Do not register again. Ask RivoCity support to complete the account setup.");
        return;
      }
      setMessage(data.session ? "Registration submitted. Your Picker ID is " + generatedId + ". Your profile is pending Admin approval." :
        "Registration submitted. Your Picker ID is " + generatedId + ". Check your email to confirm your account, then wait for Admin approval.");
      setShowRegistrationReminder(true);
    } catch (registrationError: any) {
      setLocalError(registrationError?.message || "Registration failed. Please try again.");
    } finally { setSubmitting(false); }
  };

  const captureLocation = () => {
    setLocalError("");
    if (!window.isSecureContext || !navigator.geolocation) {
      setLocalError("Location requires HTTPS and browser location access. Open this page in Chrome or Safari and allow location permission.");
      return;
    }
    setMessage("Getting your location…");
    navigator.geolocation.getCurrentPosition(position => {
      setLat(position.coords.latitude);
      setLng(position.coords.longitude);
      setLocalError("");
      setMessage("Location captured for nearby vendor matching.");
    }, error => {
      const locationMessage = error.code === error.PERMISSION_DENIED
        ? "Location permission denied. Allow location access in your browser settings and try again."
        : error.code === error.POSITION_UNAVAILABLE
          ? "Your location is currently unavailable. Check device location services and try again."
          : "Location request timed out. Move to an area with a better signal and try again.";
      setMessage("");
      setLocalError(locationMessage);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  };

  return <div className="app-viewport flex flex-col items-center justify-center bg-slate-50 px-3 py-6 sm:px-4">
    <InstallAppCard />
    <form onSubmit={mode === "login" ? onSignIn : mode === "forgot" ? requestPickerReset : register} className="picker-action-button my-auto w-full max-w-md rounded-2xl border bg-white p-4 shadow-sm sm:p-6">
      <div className="text-2xl font-black">RivoCity <span className="text-emerald-600">Picker</span></div>
      <p className="mt-1 text-sm text-slate-500">
        {mode === "login"
          ? "Worker sign in"
          : mode === "forgot"
            ? "Enter your Picker ID (e.g. PC-1234). If an account exists, we'll email a secure reset link to the registered address."
            : "Register as a Picker"}
      </p>
      {(error || localError) ? <div role="alert" className="picker-action-button mt-4 break-words rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error || localError}</div> : null}
      {message ? <div role="status" className="picker-action-button mt-4 break-words rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{message}</div> : null}
      {showRegistrationReminder ? <div role="note" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900"><strong>Important:</strong> Take a screenshot of your Picker ID and remember your 4-digit PIN. You will need them to sign in later.</div> : null}
      {mode === "forgot" ? <>
        <label className="mt-5 block text-xs font-bold text-slate-600">Picker ID
          <input value={forgotPickerId} onChange={event => setForgotPickerId(event.target.value.toUpperCase())} type="text" inputMode="text" autoCapitalize="characters" maxLength={7} placeholder="PC-1234" autoComplete="username" required className="picker-action-button form-control mt-1 w-full rounded-xl border px-3" />
        </label>
        <button type="submit" disabled={submitting || forgotCooldown > 0} className="picker-action-button touch-button mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 font-black text-white disabled:opacity-60">
          {submitting ? "Sending…" : forgotCooldown > 0 ? `Resend in ${forgotCooldown}s` : "Send Reset Link"}
        </button>
        <button type="button" onClick={() => { setMode("login"); setLocalError(""); setMessage(""); }} className="picker-action-button touch-button mt-2 w-full rounded-xl px-3 text-sm font-bold text-emerald-700">
          Back to Sign In
        </button>
      </> : <>
      {mode === "login" ? <label className="mt-5 block text-xs font-bold text-slate-600">Picker ID
        <input value={email} onChange={event => setEmail(event.target.value.toUpperCase())} type="text" inputMode="text" autoCapitalize="characters" maxLength={7} placeholder="PC-1234" autoComplete="username" required className="picker-action-button form-control mt-1 w-full rounded-xl border px-3" />
      </label> : <>
        <FormField label="Full name" value={name} onChange={setName} autoComplete="name" required />
        <FormField label="Mobile number" value={phone} onChange={value => setPhone(value.replace(/[^0-9]/g, "").slice(0, 10))} type="tel" inputMode="numeric" autoComplete="tel" maxLength={10} required />
        <FormField label="City" value={city} onChange={setCity} autoComplete="address-level2" required />
        <FormField label="Area / locality" value={locality} onChange={setLocality} autoComplete="address-level3" />
        <FormField label="Address" value={address} onChange={setAddress} autoComplete="street-address" />
        <FormField label="Pincode" value={pincode} onChange={value => setPincode(value.replace(/[^0-9]/g, "").slice(0, 6))} inputMode="numeric" autoComplete="postal-code" />
        <button type="button" onClick={captureLocation} className="picker-action-button touch-button mt-3 flex w-full items-center justify-center gap-2 rounded-xl border px-3 font-bold text-slate-700"><MapPin size={17} />{lat !== null && lng !== null ? "Location captured" : "Use current location"}</button>
        {lat !== null && lng !== null ? <p className="mt-1 break-words text-xs text-slate-500">Coordinates: {lat.toFixed(5)}, {lng.toFixed(5)}</p> : null}
        <label className="mt-3 block text-xs font-bold text-slate-600">Email
          <input value={email} onChange={event => setEmail(event.target.value)} type="email" autoComplete="email" required className="picker-action-button form-control mt-1 w-full rounded-xl border px-3" />
        </label>
      </>}
      <label className="mt-3 block text-xs font-bold text-slate-600">{mode === "login" ? "Password" : "4-digit PIN"}
        <input value={password} maxLength={mode === "login" ? 128 : 4} onChange={event => setPassword(mode === "login" ? event.target.value : event.target.value.slice(0, 4))} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required className="picker-action-button form-control mt-1 w-full rounded-xl border px-3" />
      </label>
      {mode === "login" ? (
        <div className="mt-2 flex justify-end">
          <button type="button" onClick={() => { setMode("forgot"); setForgotPickerId(/^PC-[0-9]{4}$/.test(email.trim().toUpperCase()) ? email.trim().toUpperCase() : ""); setLocalError(""); setMessage(""); }} className="text-xs font-bold text-emerald-700 hover:underline">
            Forgot password?
          </button>
        </div>
      ) : null}
      <button disabled={signingIn || submitting} className="picker-action-button touch-button mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 font-black text-white disabled:opacity-60">
        {mode === "login" ? <><LogIn size={18} />{signingIn ? "Signing in…" : "Sign In"}</> : submitting ? "Submitting…" : "Submit Registration"}
      </button>
      <button type="button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setLocalError(""); setMessage(""); }} className="picker-action-button touch-button mt-2 w-full rounded-xl px-3 text-sm font-bold text-emerald-700">
        {mode === "login" ? "New Picker? Register here" : "Already registered? Sign in"}
      </button>
      </>}
    </form>
  </div>;
}

function FormField({ label, value, onChange, type = "text", autoComplete, inputMode, maxLength, required = false }: {
  label: string; value: string; onChange: (value: string) => void; type?: "text" | "email" | "tel"; autoComplete?: string;
  inputMode?: "text" | "numeric" | "tel" | "email"; maxLength?: number; required?: boolean;
}) {
  return <label className="mt-3 block text-xs font-bold text-slate-600">{label}
    <input value={value} onChange={event => onChange(event.target.value)} type={type} autoComplete={autoComplete} inputMode={inputMode} maxLength={maxLength} required={required} className="picker-action-button form-control mt-1 w-full rounded-xl border px-3" />
  </label>;
}

function ApplicationState({ profile, workerAssigned, detail }: { profile: PickerProfile; workerAssigned: boolean; detail: string | null }) {
  const label = workerAssigned
    ? "Picker account ready"
    : profile.applicationStatus === "pending"
      ? "Waiting for approval"
      : profile.applicationStatus === "rejected"
        ? "Application not approved"
        : profile.applicationStatus === "suspended"
          ? "Picker access paused"
          : "Waiting for vendor assignment";
  const description = workerAssigned
    ? "Your Picker account is ready."
    : profile.applicationStatus === "pending"
      ? "Your profile is registered. An admin must approve it before vendors can request you."
      : profile.applicationStatus === "approved"
        ? "Your profile is approved. RivoCity or your creating vendor must assign your Picker account to a store before picking can begin."
        : "Your Picker profile cannot access order picking at this time. Contact RivoCity support for assistance.";
  return <section className="space-y-4"><div><p className="text-sm text-slate-500">Account status</p><h1 className="text-2xl font-black">{label}</h1></div>
    <div className="picker-action-button rounded-2xl border bg-white p-5"><p className="text-sm text-slate-600">{detail || description}</p>
      <p className="mt-4 break-words text-sm font-bold text-slate-500">Location: {profile.city}{profile.locality ? " · " + profile.locality : ""}</p>
      <InfoRow label="Picker ID" value={profile.pickerLoginId} /><InfoRow label="Registered email" value={profile.email} />
    </div>
  </section>;
}

function HistoryView({ tasks, completedCount, refreshing, onRefresh }: { tasks: Task[]; completedCount: number; refreshing: boolean; onRefresh: () => void }) {
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string | null>(null);
  const groupedOrders = useMemo(() => {
    const groups = new Map<string, Task[]>();
    tasks.forEach((task) => {
      const key = task.orderNumber || "—";
      groups.set(key, [...(groups.get(key) || []), task]);
    });
    return Array.from(groups.entries()).map(([orderNumber, orderTasks]) => ({
      orderNumber,
      tasks: orderTasks,
      itemCount: orderTasks.reduce((total, task) => total + task.quantity, 0),
      latestPick: orderTasks.reduce((latest, task) => {
        const time = task.completedAt ? new Date(task.completedAt).getTime() : 0;
        return time > latest ? time : latest;
      }, 0),
    })).sort((a, b) => b.latestPick - a.latestPick);
  }, [tasks]);
  const selectedOrder = groupedOrders.find((order) => order.orderNumber === selectedOrderNumber) || null;

  return <section className="space-y-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        {selectedOrder ? <button type="button" onClick={() => setSelectedOrderNumber(null)} className="picker-action-button mb-2 inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-bold text-emerald-700"><ArrowLeft size={18} />Back to history</button> : null}
        <p className="text-sm text-slate-500">Your completed picks</p>
        <h1 className="break-words text-2xl font-black">{selectedOrder ? "Order " + selectedOrder.orderNumber : "History"}</h1>
      </div>
      <button type="button" onClick={onRefresh} aria-label="Refresh history" className="picker-action-button touch-target flex shrink-0 items-center justify-center rounded-xl border bg-white text-slate-700"><RefreshCw size={18} className={refreshing ? "animate-spin" : ""} /></button>
    </div>
    {!selectedOrder ? <>
      <div className="picker-action-button rounded-2xl border bg-white p-4">
        <p className="text-xs font-bold text-slate-500">TOTAL ITEMS PICKED</p>
        <p className="mt-1 text-3xl font-black">{completedCount}</p>
        <p className="mt-1 text-sm text-slate-500">{groupedOrders.length} completed orders · {tasks.length} completed picking tasks</p>
      </div>
      {!groupedOrders.length ? <div className="picker-action-button rounded-xl border bg-white p-6 text-center text-sm text-slate-500">No completed picks found for this Picker yet.</div> :
        <div className="space-y-3">{groupedOrders.map((order) => (
          <button key={order.orderNumber} type="button" onClick={() => setSelectedOrderNumber(order.orderNumber)} className="picker-action-button flex min-h-24 w-full min-w-0 items-center justify-between gap-3 rounded-xl border bg-white p-4 text-left shadow-sm hover:border-emerald-300">
            <div className="min-w-0">
              <div className="break-words font-bold">Order {order.orderNumber}</div>
              <div className="mt-1 text-xs text-slate-500">{order.tasks.length} completed picking tasks · {order.itemCount} items</div>
              <div className="mt-1 text-xs text-slate-500">Last picked: {formatDate(order.latestPick ? new Date(order.latestPick).toISOString() : null)}</div>
            </div>
            <ChevronRight size={20} className="shrink-0 text-emerald-600" />
          </button>
        ))}</div>}
    </> : <>
      <div className="picker-action-button rounded-2xl border bg-white p-4">
        <p className="text-xs font-bold text-slate-500">ITEMS PICKED IN THIS ORDER</p>
        <p className="mt-1 text-3xl font-black">{selectedOrder.itemCount}</p>
        <p className="mt-1 text-sm text-slate-500">{selectedOrder.tasks.length} completed picking tasks</p>
      </div>
      <div className="space-y-3">{selectedOrder.tasks.map((task) => (
        <article key={task.id} className="picker-action-button flex min-w-0 items-start justify-between gap-3 rounded-xl border bg-white p-4">
          <div className="min-w-0">
            <div className="break-words font-bold">{task.productName}</div>
            <div className="mt-1 break-words text-xs text-slate-500">Quantity: {task.quantity}</div>
            <div className="mt-1 text-xs text-slate-500">Picked: {formatDate(task.completedAt)}</div>
          </div>
          <Check size={19} className="mt-1 shrink-0 text-emerald-600" />
        </article>
      ))}</div>
    </>}
  </section>;
}

function Profile({ profile, assignedVendor, registrationDetails, itemsPicked, ordersWorked, onAvailability, onRefresh, onSignOut, refreshing }: {
  profile: PickerProfile; assignedVendor: { name: string | null; area: string | null }; registrationDetails: RegistrationDetails; itemsPicked: number; ordersWorked: number;
  onAvailability: (value: "available" | "offline") => void; onRefresh: () => void; onSignOut: () => void; refreshing: boolean;
}) {
  return <section className="space-y-4">
    <div className="picker-action-button rounded-2xl border bg-white p-4 sm:p-5"><p className="text-sm text-slate-500">Picker profile</p><h1 className="mt-1 break-words text-2xl font-black">{profile.fullName}</h1>
      <p className="picker-action-button mt-2 inline-flex max-w-full items-center gap-2 break-all rounded-lg bg-emerald-50 px-3 py-2 text-sm font-black text-emerald-800"><Fingerprint size={17} className="shrink-0" />{profile.pickerLoginId || "Picker ID unavailable"}</p>
      <p className="mt-2 text-xs text-slate-500">Application: <span className="font-bold capitalize">{profile.applicationStatus}</span></p>
    </div>
    <InstallAppCard />
    <div className="picker-action-button rounded-2xl border bg-white p-4 sm:p-5"><h2 className="font-black">Personal details</h2><div className="mt-3 space-y-1">
      <InfoRow icon={<Phone size={16} />} label="Mobile number" value={profile.phone} /><InfoRow icon={<Mail size={16} />} label="Email" value={profile.email} />
      <InfoRow icon={<MapPin size={16} />} label="City" value={profile.city} /><InfoRow icon={<MapPinned size={16} />} label="Area / locality" value={profile.locality} />
      <InfoRow label="Address" value={registrationDetails.address} /><InfoRow label="Pincode" value={profile.pincode} />
      <InfoRow label="Coordinates" value={profile.latitude !== null && profile.longitude !== null ? profile.latitude + ", " + profile.longitude : null} />
      {registrationDetails.createdAt ? <InfoRow icon={<CalendarDays size={16} />} label="Registered on" value={formatDate(registrationDetails.createdAt)} /> : null}
    </div></div>
    <div className="picker-action-button rounded-2xl border bg-white p-4 sm:p-5"><h2 className="font-black">Assigned vendor</h2><div className="mt-3 space-y-1">
      <InfoRow label="Vendor name" value={assignedVendor.name} />
      <InfoRow label="Area" value={assignedVendor.area} />
    </div></div>
    <div className="picker-action-button rounded-2xl border bg-white p-4 sm:p-5"><p className="text-xs font-bold uppercase text-slate-400">Availability</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onAvailability("available")} className={"touch-button rounded-xl px-2 font-bold " + (profile.availabilityStatus === "available" ? "bg-emerald-600 text-white" : "border bg-white")}>Available</button>
        <button type="button" onClick={() => onAvailability("offline")} className={"touch-button rounded-xl px-2 font-bold " + (profile.availabilityStatus === "offline" ? "bg-slate-900 text-white" : "border bg-white")}>Offline</button>
      </div><p className="mt-2 text-xs text-slate-500">Current status: <b className="capitalize">{profile.availabilityStatus}</b></p>
    </div>
    <div className="picker-action-button rounded-2xl border bg-white p-4 sm:p-5"><h2 className="font-black">Picking record</h2><div className="mt-3 grid grid-cols-2 gap-3">
      <div className="picker-action-button rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Items picked</p><p className="mt-1 text-2xl font-black">{itemsPicked}</p></div>
      <div className="picker-action-button rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Orders worked</p><p className="mt-1 text-2xl font-black">{ordersWorked}</p></div>
    </div></div>
    <button type="button" onClick={onRefresh} className="picker-action-button touch-button flex w-full items-center justify-center gap-2 rounded-xl border bg-white px-3 font-bold"><RefreshCw size={17} className={refreshing ? "animate-spin" : ""} />Refresh profile</button>
    <button type="button" onClick={onSignOut} className="picker-action-button touch-button mb-3 flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 font-bold text-red-700"><LogOut size={17} />Log out</button>
  </section>;
}

function InfoRow({ icon, label, value }: { icon?: React.ReactNode; label: string; value: string | number | null | undefined }) {
  const displayValue = value === null || value === undefined || value === "" ? "Not provided" : String(value);
  return <div className="grid min-w-0 grid-cols-1 gap-1 border-b border-slate-100 py-3 last:border-b-0 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] sm:gap-3">
    <div className="flex min-w-0 items-center gap-2 text-xs font-bold text-slate-500">{icon ? <span className="shrink-0">{icon}</span> : null}<span>{label}</span></div>
    <div className="min-w-0 break-words text-sm font-semibold text-slate-800">{displayValue}</div>
  </div>;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function NavButton({ active, icon, label, onClick }: { active: boolean; icon: React.ReactNode; label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-current={active ? "page" : undefined}
    className={"flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-xs font-bold transition-colors " + (active ? "text-emerald-700" : "text-slate-400 hover:text-slate-700")}>
    {icon}<span>{label}</span>
  </button>;
}