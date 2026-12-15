// Shapes returned by the BloodLink API (see api/README.md).

export const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export type StockRow = {
  blood_type: BloodGroup;
  red_cells: number;
  plasma: number;
  platelets: number;
  total: number;
  expiring_7d: number;
  next_expiry: string | null;
};
export type Stock = { hospital_id: number | null; groups: StockRow[] };

export type Shortage = {
  code: number;
  wilaya: string;
  region: 'Centre' | 'Est' | 'Ouest' | 'Sud';
  blood_type: BloodGroup;
  bags: number;
  units_per_day: number;
  days_of_supply: number | null;
};

export type Role = 'manager' | 'hospital' | 'centre';

/** GET /auth/me */
export type Me = {
  id: number | null;
  name: string;
  role: Role;
  facility_id: number | null;
  via: 'session' | 'key' | 'system';
  scope: 'read' | 'write';
};

/** A facility: hospital (CHU, EPH) or blood transfusion centre (CTS). */
export type Hospital = {
  id: number;
  name: string;
  type: 'CHU' | 'EPH' | 'CTS';
  wilaya_code: number;
  wilaya: string;
  region: string;
  phone: string | null;
  address: string | null;
};

export type Wilaya = { code: number; name: string; region: string };

export type User = {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  facility_id: number | null;
  facility: string | null;
  active: boolean;
  created_at: string;
  last_login: string | null;
};

export type ApiKey = {
  id: number;
  name: string;
  key_prefix: string;
  scope: 'read' | 'write';
  status: 'pending' | 'active' | 'rejected' | 'revoked';
  facility_id: number | null;
  facility: string | null;
  requested_by: string | null;
  decided_by: string | null;
  created_at: string;
  decided_at: string | null;
  last_used_at: string | null;
};

export type Bag = {
  id: number;
  blood_type: BloodGroup;
  component: 'red_cells' | 'plasma' | 'platelets';
  status: 'available' | 'reserved' | 'used' | 'expired';
  collected_at: string;
  expires_at: string;
  donor_id: number | null;
  transfer_request_id: number | null;
};

export type FillableRequest = {
  id: number;
  blood_type: BloodGroup;
  quantity: number;
  urgency: 'normal' | 'urgent' | 'emergency';
  created_at: string;
  requesting_hospital: string;
  wilaya: string;
  region: string;
  my_bags: number;
};

export type TransferRequest = {
  id: number;
  blood_type: BloodGroup;
  quantity: number;
  urgency: 'normal' | 'urgent' | 'emergency';
  status: 'open' | 'fulfilled' | 'cancelled';
  created_at: string;
  requesting_hospital_id: number;
  requesting_hospital: string;
  wilaya: string;
  region: string;
  supplying_hospital?: string | null;
};

export type Supplier = {
  hospital_id: number;
  hospital: string;
  wilaya: string;
  bags: number;
  first_expiry: string;
  rank: number;
};

export type Donor = {
  id: number;
  full_name: string;
  blood_type: BloodGroup;
  sex: 'M' | 'F';
  birth_date: string;
  last_donation_at: string | null;
  can_donate: boolean;
};

/** GET /analytics (national) or /analytics?mine=true (own facility). */
export type Analytics = {
  facility_id: number | null;
  requests_daily: { day: string; normal: number; urgent: number; emergency: number; requests: number; fulfilled: number }[];
  expiring_daily: { day: string; red_cells: number; other: number }[];
  collected_weekly: { week: string; bags: number }[];
  regions: { region: string; red_cells: number; per_day: number; days_of_supply: number | null }[];
  facilities: { id: number; name: string; type: 'CHU' | 'EPH' | 'CTS'; red_cells: number; rank: number }[];
};

/** GET /system/health (managers): API process, database probe, endpoints. */
export type EndpointHealth = {
  method: string;
  url: string;
  public: boolean;
  access: string;
  purpose: string;
  calls: number;
  ok: number;
  client_errors: number;
  server_errors: number;
  p50_ms: number | null;
  p95_ms: number | null;
  last_status: number | null;
  last_at: string | null;
};
export type SystemHealth = {
  started_at: string;
  uptime_s: number;
  node: string;
  memory_mb: number;
  db: {
    ok: boolean;
    latency_ms: number | null;
    version?: string;
    size?: string;
    connections?: number;
    connected_as?: string;
    error?: string;
    pool: { total: number; idle: number; waiting: number };
  };
  routes: EndpointHealth[];
};
