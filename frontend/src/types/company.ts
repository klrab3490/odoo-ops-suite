export interface Company {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  website: string | null;
  vat: string | null;
  company_registry: string | null;
  street: string | null;
  street2: string | null;
  city: string | null;
  zip: string | null;
  state_id: [number, string] | null;
  country_id: [number, string] | null;
  currency_id: [number, string] | null;
}

export interface CompanyUpdatePayload {
  name?: string;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  website?: string | null;
  vat?: string | null;
  company_registry?: string | null;
  street?: string | null;
  street2?: string | null;
  city?: string | null;
  zip?: string | null;
  state_id?: number | null;
  country_id?: number | null;
}

export interface LocationItem {
  id: number;
  name: string;
  code?: string | null;
}

export interface LocationMetadata {
  countries: LocationItem[];
  states: LocationItem[];
}
