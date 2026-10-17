"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Tag,
  Search,
  Plus,
  Edit2,
  Trash2,
  Check,
  X,
  Loader2,
  Package,
  RefreshCw,
  Calendar,
  Mail,
  Phone,
  MapPin,
  Building2,
  Copy,
  UserPlus,
  Save,
  AlertTriangle,
} from "lucide-react";
import {
  PricelistSummary,
  PricelistDetail,
  PricelistItem,
  ProductOption,
  PricelistPartnerInfo,
  PricelistPartnerUpdatePayload,
  CustomerOption,
  CurrencyOption,
} from "@/types/pricelist";
import { LocationMetadata } from "@/types/company";
import {
  fetchPricelists,
  fetchPricelist,
  createPricelist,
  deletePricelist,
  updatePricelist,
  fetchProductOptions,
  createPricelistItem,
  updatePricelistItem,
  deletePricelistItem,
  updatePricelistPartner,
  fetchCustomerOptions,
  linkCustomerToPricelist,
  fetchLocationsMetadata,
  fetchCurrencyOptions,
} from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { Dialog, buttonStyles } from "./Dialog";

interface PriceListsViewProps {
  onToast: (msg: string, type: "success" | "error" | "info") => void;
}

export function PriceListsView({ onToast }: PriceListsViewProps) {
  // Master List State
  const [pricelists, setPricelists] = useState<PricelistSummary[]>([]);
  const [selectedPricelistId, setSelectedPricelistId] = useState<number | null>(null);
  const [pricelistDetail, setPricelistDetail] = useState<PricelistDetail | null>(null);
  const [productOptions, setProductOptions] = useState<ProductOption[]>([]);
  const [locations, setLocations] = useState<LocationMetadata | null>(null);

  // Loading States
  const [isLoadingLists, setIsLoadingLists] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isSubmittingRule, setIsSubmittingRule] = useState(false);
  const [isCreatingList, setIsCreatingList] = useState(false);
  const [isDeletingList, setIsDeletingList] = useState(false);
  const [isDeletingItem, setIsDeletingItem] = useState(false);
  const [isSavingPartner, setIsSavingPartner] = useState(false);
  const [isLinkingPartner, setIsLinkingPartner] = useState(false);

  // Filters & Search
  const [listSearch, setListSearch] = useState("");
  const [activeOnly, setActiveOnly] = useState(false);
  const [itemSearch, setItemSearch] = useState("");

  // Inline Price Editing State (itemId -> string value)
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [editingPriceVal, setEditingPriceVal] = useState<string>("");
  const [editingMinQtyVal, setEditingMinQtyVal] = useState<string>("");
  const [isSavingInline, setIsSavingInline] = useState(false);

  // Modals
  const [isAddRuleOpen, setIsAddRuleOpen] = useState(false);
  const [isNewListOpen, setIsNewListOpen] = useState(false);
  const [isRenameOpen, setIsRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [deleteItemTarget, setDeleteItemTarget] = useState<PricelistItem | null>(null);
  const [deleteListTarget, setDeleteListTarget] = useState<{ id: number; name: string } | null>(null);

  // Partner / Address & Email State
  const [isEditPartnerOpen, setIsEditPartnerOpen] = useState(false);
  const [isLinkPartnerOpen, setIsLinkPartnerOpen] = useState(false);
  const [customerOptions, setCustomerOptions] = useState<CustomerOption[]>([]);
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");
  const [isLoadingCustomers, setIsLoadingCustomers] = useState(false);

  // Currencies
  const [currencyOptions, setCurrencyOptions] = useState<CurrencyOption[]>([
    { id: 128, name: "AED", symbol: "AED" },
    { id: 1, name: "USD", symbol: "$" },
  ]);

  const [partnerFormData, setPartnerFormData] = useState<{
    partner_id: number | null;
    name: string;
    email: string;
    phone: string;
    mobile: string;
    street: string;
    street2: string;
    city: string;
    zip: string;
    state_id: number | null;
    country_id: number | null;
  }>({
    partner_id: null,
    name: "",
    email: "",
    phone: "",
    mobile: "",
    street: "",
    street2: "",
    city: "",
    zip: "",
    state_id: null,
    country_id: null,
  });

  // New Rule Form State
  const [newRuleProductTmplId, setNewRuleProductTmplId] = useState<number | "">("");
  const [newRuleMinQty, setNewRuleMinQty] = useState<string>("1.0");
  const [newRulePrice, setNewRulePrice] = useState<string>("");
  const [newRuleStartDate, setNewRuleStartDate] = useState<string>("");
  const [newRuleEndDate, setNewRuleEndDate] = useState<string>("");
  const [productSearchTerm, setProductSearchTerm] = useState("");

  // New Pricelist Form State
  const [newListName, setNewListName] = useState("");
  const [newListCurrencyId, setNewListCurrencyId] = useState<number>(128);
  const [newListPartnerId, setNewListPartnerId] = useState<number | "">("");
  const [newListCustomerSearch, setNewListCustomerSearch] = useState("");

  // Sync All Pricelists & Metadata on mount or when activeOnly changes
  useEffect(() => {
    let ignore = false;
    async function syncPricelists() {
      try {
        const [lists, prods, locs, currs, custs] = await Promise.all([
          fetchPricelists(undefined, activeOnly),
          fetchProductOptions().catch(() => []),
          fetchLocationsMetadata().catch(() => ({ countries: [], states: [] })),
          fetchCurrencyOptions().catch(() => [
            { id: 128, name: "AED", symbol: "AED" },
            { id: 1, name: "USD", symbol: "$" },
          ]),
          fetchCustomerOptions().catch(() => []),
        ]);
        if (ignore) return;
        setPricelists(lists);
        setProductOptions(prods);
        setLocations(locs);
        setCurrencyOptions(currs);
        setCustomerOptions(custs);

        if (lists.length > 0) {
          setSelectedPricelistId((prev) => prev ?? lists[0].id);
        }
      } catch (err: unknown) {
        if (!ignore) {
          const msg = err instanceof Error ? err.message : String(err);
          onToast(`Error loading pricelists: ${msg}`, "error");
        }
      } finally {
        if (!ignore) {
          setIsLoadingLists(false);
        }
      }
    }
    syncPricelists();
    return () => {
      ignore = true;
    };
  }, [activeOnly, onToast]);

  // Sync Detail of Selected Pricelist
  useEffect(() => {
    let ignore = false;
    async function syncDetail() {
      if (!selectedPricelistId) {
        return;
      }
      try {
        const detail = await fetchPricelist(selectedPricelistId);
        if (!ignore) {
          setPricelistDetail(detail);
        }
      } catch (err: unknown) {
        if (!ignore) {
          const msg = err instanceof Error ? err.message : String(err);
          onToast(`Error loading pricelist details: ${msg}`, "error");
        }
      } finally {
        if (!ignore) {
          setIsLoadingDetail(false);
        }
      }
    }
    syncDetail();
    return () => {
      ignore = true;
    };
  }, [selectedPricelistId, onToast]);

  // Load All Pricelists (for manual refresh)
  const loadPricelists = useCallback(
    async (preferId?: number) => {
      setIsLoadingLists(true);
      try {
        const [lists, prods] = await Promise.all([
          fetchPricelists(undefined, activeOnly),
          fetchProductOptions().catch(() => []),
        ]);
        setPricelists(lists);
        setProductOptions(prods);

        const targetId = preferId || (lists.length > 0 ? lists[0].id : null);
        if (targetId) {
          setSelectedPricelistId(targetId);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        onToast(`Error loading pricelists: ${msg}`, "error");
      } finally {
        setIsLoadingLists(false);
      }
    },
    [activeOnly, onToast]
  );

  // Load Detail (for manual refresh)
  const loadDetail = useCallback(
    async (id: number) => {
      setIsLoadingDetail(true);
      try {
        const detail = await fetchPricelist(id);
        setPricelistDetail(detail);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        onToast(`Error loading pricelist rules: ${msg}`, "error");
      } finally {
        setIsLoadingDetail(false);
      }
    },
    [onToast]
  );

  // Filter Pricelists List
  const filteredPricelists = useMemo(() => {
    return pricelists.filter((pl) => {
      if (listSearch.trim()) {
        const term = listSearch.toLowerCase();
        const matchesName = pl.name.toLowerCase().includes(term);
        const matchesPartner = pl.partner_name && pl.partner_name.toLowerCase().includes(term);
        const matchesEmail = pl.partner_email && pl.partner_email.toLowerCase().includes(term);
        const matchesCity = pl.partner_city && pl.partner_city.toLowerCase().includes(term);
        return matchesName || matchesPartner || matchesEmail || matchesCity;
      }
      return true;
    });
  }, [pricelists, listSearch]);

  // Filter Items in Selected Pricelist
  const filteredItems = useMemo(() => {
    if (!pricelistDetail) return [];
    if (!itemSearch.trim()) return pricelistDetail.items;

    const term = itemSearch.toLowerCase();
    return pricelistDetail.items.filter((item) => {
      const name = (item.product_name || "").toLowerCase();
      const code = (item.product_code || "").toLowerCase();
      const disp = (item.display_name || "").toLowerCase();
      return name.includes(term) || code.includes(term) || disp.includes(term);
    });
  }, [pricelistDetail, itemSearch]);

  // Filter products for the add rule modal
  const filteredProductOptions = useMemo(() => {
    if (!productSearchTerm.trim()) return productOptions;
    const term = productSearchTerm.toLowerCase();
    return productOptions.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        (p.default_code && p.default_code.toLowerCase().includes(term))
    );
  }, [productOptions, productSearchTerm]);

  // Filter customer options for linking modal
  const filteredCustomerOptions = useMemo(() => {
    if (!customerSearchTerm.trim()) return customerOptions;
    const term = customerSearchTerm.toLowerCase();
    return customerOptions.filter(
      (c) =>
        c.name.toLowerCase().includes(term) ||
        (c.email && c.email.toLowerCase().includes(term)) ||
        (c.city && c.city.toLowerCase().includes(term))
    );
  }, [customerOptions, customerSearchTerm]);

  // Filter customer options for creating new pricelist modal
  const filteredNewListCustomerOptions = useMemo(() => {
    if (!newListCustomerSearch.trim()) return customerOptions.slice(0, 50);
    const term = newListCustomerSearch.toLowerCase();
    return customerOptions.filter(
      (c) =>
        c.name.toLowerCase().includes(term) ||
        (c.email && c.email.toLowerCase().includes(term)) ||
        (c.city && c.city.toLowerCase().includes(term))
    ).slice(0, 50);
  }, [customerOptions, newListCustomerSearch]);

  // Inline Price Editing Handlers
  const startInlineEdit = (item: PricelistItem) => {
    setEditingItemId(item.id);
    setEditingPriceVal(item.fixed_price.toString());
    setEditingMinQtyVal(item.min_quantity.toString());
  };

  const cancelInlineEdit = () => {
    setEditingItemId(null);
    setEditingPriceVal("");
    setEditingMinQtyVal("");
  };

  const saveInlineEdit = async (itemId: number) => {
    const priceNum = parseFloat(editingPriceVal);
    const minQtyNum = parseFloat(editingMinQtyVal);

    if (isNaN(priceNum) || priceNum < 0) {
      onToast("Please enter a valid positive price.", "error");
      return;
    }

    setIsSavingInline(true);
    try {
      const updatedItem = await updatePricelistItem(itemId, {
        fixed_price: priceNum,
        min_quantity: isNaN(minQtyNum) ? 1.0 : minQtyNum,
      });

      if (pricelistDetail) {
        setPricelistDetail({
          ...pricelistDetail,
          items: pricelistDetail.items.map((it) => (it.id === itemId ? updatedItem : it)),
        });
      }

      cancelInlineEdit();
      onToast(`Price updated to ${formatAmount(priceNum)} AED!`, "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to update price: ${msg}`, "error");
    } finally {
      setIsSavingInline(false);
    }
  };

  // Delete Rule Handler
  const handleDeleteItem = async () => {
    if (!deleteItemTarget || !selectedPricelistId) return;

    setIsDeletingItem(true);
    try {
      await deletePricelistItem(deleteItemTarget.id);
      onToast("Pricing rule removed successfully.", "success");

      if (pricelistDetail) {
        setPricelistDetail({
          ...pricelistDetail,
          items: pricelistDetail.items.filter((it) => it.id !== deleteItemTarget.id),
        });
      }

      setPricelists((prev) =>
        prev.map((pl) =>
          pl.id === selectedPricelistId
            ? { ...pl, items_count: Math.max(0, pl.items_count - 1) }
            : pl
        )
      );

      setDeleteItemTarget(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to delete price rule: ${msg}`, "error");
    } finally {
      setIsDeletingItem(false);
    }
  };

  // Add Rule Handler
  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPricelistId) return;

    if (!newRuleProductTmplId) {
      onToast("Please select a product.", "error");
      return;
    }

    const priceNum = parseFloat(newRulePrice);
    if (isNaN(priceNum) || priceNum < 0) {
      onToast("Please enter a valid price.", "error");
      return;
    }

    const minQtyNum = parseFloat(newRuleMinQty) || 1.0;

    setIsSubmittingRule(true);
    try {
      const newItem = await createPricelistItem({
        pricelist_id: selectedPricelistId,
        product_tmpl_id: Number(newRuleProductTmplId),
        min_quantity: minQtyNum,
        fixed_price: priceNum,
        date_start: newRuleStartDate || null,
        date_end: newRuleEndDate || null,
      });

      if (pricelistDetail) {
        setPricelistDetail({
          ...pricelistDetail,
          items: [newItem, ...pricelistDetail.items],
        });
      }

      setPricelists((prev) =>
        prev.map((pl) =>
          pl.id === selectedPricelistId
            ? { ...pl, items_count: pl.items_count + 1 }
            : pl
        )
      );

      setIsAddRuleOpen(false);
      setNewRuleProductTmplId("");
      setNewRulePrice("");
      setNewRuleMinQty("1.0");
      setNewRuleStartDate("");
      setNewRuleEndDate("");
      setProductSearchTerm("");

      onToast("New pricing rule added to pricelist!", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to add pricing rule: ${msg}`, "error");
    } finally {
      setIsSubmittingRule(false);
    }
  };

  // Create Pricelist Handler
  const handleCreatePricelist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) {
      onToast("Please enter a price list name.", "error");
      return;
    }

    setIsCreatingList(true);
    try {
      const created = await createPricelist({
        name: newListName.trim(),
        currency_id: newListCurrencyId || 128,
        partner_id: newListPartnerId ? Number(newListPartnerId) : undefined,
      });
      onToast(`Price list "${created.name}" created successfully!`, "success");
      setIsNewListOpen(false);
      setNewListName("");
      setNewListCurrencyId(128);
      setNewListPartnerId("");
      setNewListCustomerSearch("");
      await loadPricelists(created.id);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to create price list: ${msg}`, "error");
    } finally {
      setIsCreatingList(false);
    }
  };

  // Delete Pricelist Handler
  const handleDeletePricelist = async () => {
    if (!deleteListTarget) return;

    setIsDeletingList(true);
    try {
      await deletePricelist(deleteListTarget.id);
      onToast(`Price list "${deleteListTarget.name}" deleted successfully.`, "success");

      const remaining = pricelists.filter((pl) => pl.id !== deleteListTarget.id);
      setPricelists(remaining);

      if (selectedPricelistId === deleteListTarget.id) {
        if (remaining.length > 0) {
          setSelectedPricelistId(remaining[0].id);
        } else {
          setSelectedPricelistId(null);
          setPricelistDetail(null);
        }
      }

      setDeleteListTarget(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to delete price list: ${msg}`, "error");
    } finally {
      setIsDeletingList(false);
    }
  };

  // Rename Pricelist Handler
  const handleRenamePricelist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPricelistId || !renameValue.trim()) return;

    try {
      const updated = await updatePricelist(selectedPricelistId, {
        name: renameValue.trim(),
      });
      if (pricelistDetail) {
        setPricelistDetail({ ...pricelistDetail, name: updated.name });
      }
      setPricelists((prev) =>
        prev.map((pl) => (pl.id === selectedPricelistId ? { ...pl, name: updated.name } : pl))
      );
      setIsRenameOpen(false);
      onToast("Pricelist renamed successfully.", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to rename pricelist: ${msg}`, "error");
    }
  };

  // Product Selection for Add Rule Modal
  const handleProductSelectChange = (tmplIdStr: string) => {
    if (!tmplIdStr) {
      setNewRuleProductTmplId("");
      return;
    }
    const tmplId = Number(tmplIdStr);
    setNewRuleProductTmplId(tmplId);
    const prod = productOptions.find((p) => p.product_tmpl_id === tmplId);
    if (prod && !newRulePrice) {
      setNewRulePrice(prod.list_price.toString());
    }
  };

  // Open Edit Partner Address & Email Modal
  const handleOpenEditPartner = (p: PricelistPartnerInfo) => {
    setPartnerFormData({
      partner_id: p.id,
      name: p.name || "",
      email: p.email || "",
      phone: p.phone || "",
      mobile: p.mobile || "",
      street: p.street || "",
      street2: p.street2 || "",
      city: p.city || "",
      zip: p.zip || "",
      state_id: p.state_id ? p.state_id[0] : null,
      country_id: p.country_id ? p.country_id[0] : null,
    });
    setIsEditPartnerOpen(true);
  };

  // Save Partner Address & Email
  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPricelistId || !partnerFormData.partner_id) return;

    setIsSavingPartner(true);
    try {
      const payload: PricelistPartnerUpdatePayload = {
        partner_id: partnerFormData.partner_id,
        name: partnerFormData.name.trim() || undefined,
        email: partnerFormData.email.trim() || null,
        phone: partnerFormData.phone.trim() || null,
        mobile: partnerFormData.mobile.trim() || null,
        street: partnerFormData.street.trim() || null,
        street2: partnerFormData.street2.trim() || null,
        city: partnerFormData.city.trim() || null,
        zip: partnerFormData.zip.trim() || null,
        state_id: partnerFormData.state_id,
        country_id: partnerFormData.country_id,
      };

      const updatedPartner = await updatePricelistPartner(selectedPricelistId, payload);

      if (pricelistDetail) {
        setPricelistDetail({
          ...pricelistDetail,
          partner: updatedPartner,
          partners: pricelistDetail.partners.map((p) =>
            p.id === updatedPartner.id ? updatedPartner : p
          ),
        });
      }

      // Sync summary list preview
      setPricelists((prev) =>
        prev.map((pl) =>
          pl.id === selectedPricelistId
            ? {
                ...pl,
                partner_name: updatedPartner.name,
                partner_email: updatedPartner.email,
                partner_city: updatedPartner.city,
              }
            : pl
        )
      );

      setIsEditPartnerOpen(false);
      onToast("Customer address and email updated successfully in Odoo!", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to update customer details: ${msg}`, "error");
    } finally {
      setIsSavingPartner(false);
    }
  };

  // Open Link Partner Modal
  const handleOpenLinkPartner = async () => {
    setIsLinkPartnerOpen(true);
    setIsLoadingCustomers(true);
    try {
      const opts = await fetchCustomerOptions();
      setCustomerOptions(opts);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to load customer list: ${msg}`, "error");
    } finally {
      setIsLoadingCustomers(false);
    }
  };

  // Link Selected Customer to Pricelist
  const handleLinkCustomer = async (cust: CustomerOption) => {
    if (!selectedPricelistId) return;

    setIsLinkingPartner(true);
    try {
      const linked = await linkCustomerToPricelist(selectedPricelistId, cust.id);

      if (pricelistDetail) {
        setPricelistDetail({
          ...pricelistDetail,
          partner: linked,
          partners: [linked, ...(pricelistDetail.partners || [])],
        });
      }

      setPricelists((prev) =>
        prev.map((pl) =>
          pl.id === selectedPricelistId
            ? {
                ...pl,
                partner_name: linked.name,
                partner_email: linked.email,
                partner_city: linked.city,
              }
            : pl
        )
      );

      setIsLinkPartnerOpen(false);
      onToast(`Linked ${cust.name} to this price list!`, "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to link customer: ${msg}`, "error");
    } finally {
      setIsLinkingPartner(false);
    }
  };

  // Stats calculation
  const stats = useMemo(() => {
    if (!pricelistDetail || pricelistDetail.items.length === 0) {
      return { total: 0, avg: 0, min: 0, max: 0 };
    }
    const prices = pricelistDetail.items.map((it) => it.fixed_price).filter((p) => p > 0);
    const total = pricelistDetail.items.length;
    const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0;
    const min = prices.length ? Math.min(...prices) : 0;
    const max = prices.length ? Math.max(...prices) : 0;
    return { total, avg, min, max };
  }, [pricelistDetail]);

  const currencyLabel = pricelistDetail?.currency_id ? pricelistDetail.currency_id[1] : "AED";
  const panelCls =
    "bg-white rounded-xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04)] overflow-hidden flex flex-col h-[720px] lg:h-[calc(100dvh-8rem)] lg:min-h-[620px]";

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-slate-500">
          <span className="font-medium text-slate-800 tabular">{pricelists.length}</span> price lists in Odoo
          {activeOnly && " (active only)"}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (selectedPricelistId) loadDetail(selectedPricelistId);
              loadPricelists(selectedPricelistId || undefined);
            }}
            disabled={isLoadingLists || isLoadingDetail}
            className={buttonStyles.secondary}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLists || isLoadingDetail ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setNewListName("");
              setNewListPartnerId("");
              setNewListCustomerSearch("");
              setIsNewListOpen(true);
            }}
            className={buttonStyles.primary}
          >
            <Plus className="w-4 h-4" />
            New price list
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-4 items-start">
        {/* ─── Price list picker ─── */}
        <aside className={panelCls}>
          <div className="p-3 space-y-2 border-b border-slate-100">
            <SearchInput value={listSearch} onChange={setListSearch} placeholder="Search list, customer, email or city" />
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[12px] text-slate-500 tabular">
                {filteredPricelists.length === pricelists.length
                  ? `${pricelists.length} lists`
                  : `${filteredPricelists.length} of ${pricelists.length}`}
              </span>
              <label className="flex items-center gap-1.5 text-[12.5px] text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={activeOnly}
                  onChange={(e) => setActiveOnly(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-teal-700"
                />
                Active only
              </label>
            </div>
          </div>

          <ul className="flex-1 overflow-y-auto scroll-quiet p-1.5 space-y-0.5">
            {isLoadingLists ? (
              Array.from({ length: 7 }).map((_, i) => (
                <li key={i} className="px-3 py-2.5 space-y-1.5">
                  <span className="block h-3.5 w-2/3 rounded bg-slate-200/70 animate-pulse" />
                  <span className="block h-3 w-1/2 rounded bg-slate-100 animate-pulse" />
                </li>
              ))
            ) : filteredPricelists.length === 0 ? (
              <li className="py-12 text-center">
                <Tag className="w-6 h-6 mx-auto text-slate-300" />
                <p className="mt-2 text-[13px] text-slate-500">No price lists match.</p>
              </li>
            ) : (
              filteredPricelists.map((pl) => {
                const isSelected = pl.id === selectedPricelistId;
                const meta = pl.partner_email || pl.partner_city;
                return (
                  <li key={pl.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => setSelectedPricelistId(pl.id)}
                      aria-current={isSelected ? "true" : undefined}
                      className={`w-full text-left pl-3 pr-10 py-2.5 rounded-lg transition ${
                        isSelected ? "bg-teal-50 ring-1 ring-inset ring-teal-600/25" : "hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-[13px] ${
                            isSelected ? "font-semibold text-teal-900" : "font-medium text-slate-800"
                          }`}
                        >
                          {pl.name}
                        </span>
                        {!pl.active && (
                          <span className="text-[10.5px] px-1.5 rounded bg-slate-100 text-slate-500">Archived</span>
                        )}
                      </span>
                      {pl.partner_name && pl.partner_name !== pl.name && (
                        <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-slate-600 truncate">
                          <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{pl.partner_name}</span>
                        </span>
                      )}
                      <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-slate-400">
                        {meta ? <span className="truncate">{meta}</span> : <span>No customer linked</span>}
                        <span>·</span>
                        <span className="tabular whitespace-nowrap">
                          {pl.items_count} {pl.items_count === 1 ? "rule" : "rules"}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteListTarget({ id: pl.id, name: pl.name })}
                      aria-label={`Delete price list ${pl.name}`}
                      title="Delete price list"
                      className="absolute right-1.5 top-2 p-1.5 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-rose-600 hover:bg-rose-50 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </aside>

        {/* ─── Selected price list ─── */}
        <section className={panelCls} aria-label="Price list details">
          {pricelistDetail && pricelistDetail.id === selectedPricelistId ? (
            <>
              <div className="p-5 border-b border-slate-100 space-y-4">
                {/* Title row */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[17px] font-semibold tracking-tight text-slate-900 truncate">
                        {pricelistDetail.name}
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setRenameValue(pricelistDetail.name);
                          setIsRenameOpen(true);
                        }}
                        aria-label="Rename price list"
                        title="Rename"
                        className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="mt-0.5 text-[12.5px] text-slate-500">
                      <span className="font-mono text-slate-400">#{pricelistDetail.id}</span> · {currencyLabel} ·{" "}
                      <span className="tabular">{pricelistDetail.items.length}</span> pricing rules
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDeleteListTarget({ id: pricelistDetail.id, name: pricelistDetail.name })}
                      className={buttonStyles.ghost + " hover:!text-rose-700 hover:!bg-rose-50"}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNewRuleProductTmplId("");
                        setNewRulePrice("");
                        setNewRuleMinQty("1.0");
                        setNewRuleStartDate("");
                        setNewRuleEndDate("");
                        setProductSearchTerm("");
                        setIsAddRuleOpen(true);
                      }}
                      className={buttonStyles.primary}
                    >
                      <Plus className="w-4 h-4" />
                      Add price rule
                    </button>
                  </div>
                </div>

                {/* Customer */}
                <div className="rounded-lg bg-slate-50/80 ring-1 ring-inset ring-slate-200/70">
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2 border-b border-slate-200/60">
                    <span className="flex items-center gap-2 text-[12.5px] font-medium text-slate-700">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      Customer
                      {pricelistDetail.partner && (
                        <span className="font-mono text-[11.5px] font-normal text-slate-400">
                          #{pricelistDetail.partner.id}
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-0.5">
                      {pricelistDetail.partner && (
                        <button
                          type="button"
                          onClick={() => handleOpenEditPartner(pricelistDetail.partner!)}
                          className={buttonStyles.ghost + " !py-1"}
                        >
                          <Edit2 className="w-3 h-3" />
                          Edit
                        </button>
                      )}
                      <button type="button" onClick={handleOpenLinkPartner} className={buttonStyles.ghost + " !py-1"}>
                        <UserPlus className="w-3 h-3" />
                        {pricelistDetail.partner ? "Change" : "Assign customer"}
                      </button>
                    </div>
                  </div>

                  {pricelistDetail.partner ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 px-3.5 py-3 text-[13px]">
                      <div className="min-w-0 space-y-1.5">
                        <p className="font-medium text-slate-900 truncate">{pricelistDetail.partner.name}</p>
                        <p className="flex items-center gap-2 min-w-0 text-slate-600">
                          <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {pricelistDetail.partner.email ? (
                            <>
                              <a
                                href={`mailto:${pricelistDetail.partner.email}`}
                                className="truncate text-teal-700 hover:underline"
                              >
                                {pricelistDetail.partner.email}
                              </a>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(pricelistDetail.partner!.email!);
                                  onToast("Email copied.", "info");
                                }}
                                aria-label="Copy email"
                                title="Copy email"
                                className="p-0.5 rounded text-slate-400 hover:text-slate-700 shrink-0"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            </>
                          ) : (
                            <span className="text-slate-400">No email in Odoo</span>
                          )}
                        </p>
                        {(pricelistDetail.partner.phone || pricelistDetail.partner.mobile) && (
                          <p className="flex items-center gap-2 text-slate-600">
                            <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="tabular">{pricelistDetail.partner.phone || pricelistDetail.partner.mobile}</span>
                          </p>
                        )}
                      </div>
                      <p className="flex items-start gap-2 text-slate-600 md:pt-[26px]">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        {pricelistDetail.partner.street || pricelistDetail.partner.city ? (
                          <span className="leading-relaxed">
                            {[
                              pricelistDetail.partner.street,
                              pricelistDetail.partner.street2,
                              pricelistDetail.partner.city,
                              pricelistDetail.partner.state_id ? pricelistDetail.partner.state_id[1] : null,
                              pricelistDetail.partner.country_id ? pricelistDetail.partner.country_id[1] : null,
                              pricelistDetail.partner.zip,
                            ]
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        ) : (
                          <span className="text-slate-400">No address in Odoo</span>
                        )}
                      </p>
                    </div>
                  ) : (
                    <p className="px-3.5 py-3 text-[13px] text-slate-500">
                      No customer is linked to this price list yet.
                    </p>
                  )}
                </div>

                {/* Stats */}
                <dl className="grid grid-cols-3 divide-x divide-slate-100 rounded-lg ring-1 ring-inset ring-slate-200/70">
                  <div className="px-3.5 py-2.5">
                    <dt className="text-[12px] text-slate-500">Rules</dt>
                    <dd className="mt-0.5 text-[17px] font-semibold tracking-tight text-slate-900 tabular">{stats.total}</dd>
                  </div>
                  <div className="px-3.5 py-2.5">
                    <dt className="text-[12px] text-slate-500">Average price</dt>
                    <dd className="mt-0.5 text-[17px] font-semibold tracking-tight text-slate-900 tabular">
                      <span className="text-[11px] font-medium text-slate-400 mr-1">{currencyLabel}</span>
                      {formatAmount(stats.avg)}
                    </dd>
                  </div>
                  <div className="px-3.5 py-2.5">
                    <dt className="text-[12px] text-slate-500">Range</dt>
                    <dd className="mt-0.5 text-[17px] font-semibold tracking-tight text-slate-900 tabular truncate">
                      {stats.total > 0 ? `${formatAmount(stats.min)} – ${formatAmount(stats.max)}` : "—"}
                    </dd>
                  </div>
                </dl>

                {pricelistDetail.items.length > 0 && (
                  <SearchInput value={itemSearch} onChange={setItemSearch} placeholder="Filter rules by product name or code" />
                )}
              </div>

              {/* Rules table */}
              <div className="flex-1 overflow-y-auto scroll-quiet">
                {isLoadingDetail ? (
                  <div className="p-5 space-y-2.5" aria-busy="true">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <span key={i} className="block h-9 rounded-lg bg-slate-100/80 animate-pulse" />
                    ))}
                  </div>
                ) : filteredItems.length === 0 ? (
                  <div className="py-16 flex flex-col items-center text-center px-6">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center">
                      <Package className="w-5 h-5" />
                    </div>
                    <p className="mt-3 text-[14px] font-medium text-slate-800">
                      {itemSearch ? "No rules match" : "No custom prices yet"}
                    </p>
                    <p className="mt-1 text-[13px] text-slate-500 max-w-xs">
                      {itemSearch
                        ? "Try a different product name or code."
                        : "Add a price rule to give this customer a custom rate on a product."}
                    </p>
                  </div>
                ) : (
                  <table className="w-full text-[13px]">
                    <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur text-[12px] text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 pl-5 pr-3 text-left font-medium">Product</th>
                        <th className="py-2.5 px-3 text-right font-medium">Min qty</th>
                        <th className="py-2.5 px-3 text-right font-medium">Price ({currencyLabel})</th>
                        <th className="py-2.5 px-3 text-left font-medium">Valid</th>
                        <th className="py-2.5 pl-3 pr-5">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredItems.map((item) => {
                        const isEditingThis = editingItemId === item.id;
                        return (
                          <tr
                            key={item.id}
                            className={`group transition-colors ${isEditingThis ? "bg-teal-50/50" : "hover:bg-slate-50/70"}`}
                          >
                            <td className="py-2.5 pl-5 pr-3">
                              <div className="flex items-center gap-2 min-w-0">
                                {item.product_code && (
                                  <span className="px-1.5 py-px rounded font-mono text-[11px] bg-slate-100 text-slate-600 shrink-0">
                                    {item.product_code}
                                  </span>
                                )}
                                <span className="font-medium text-slate-900 truncate">{item.product_name}</span>
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-right text-slate-600 tabular">
                              {isEditingThis ? (
                                <input
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  value={editingMinQtyVal}
                                  onChange={(e) => setEditingMinQtyVal(e.target.value)}
                                  aria-label="Minimum quantity"
                                  className="w-20 px-2 py-1 text-right text-[13px] rounded-md bg-white ring-1 ring-inset ring-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/40 tabular"
                                />
                              ) : (
                                item.min_quantity
                              )}
                            </td>

                            <td className="py-2.5 px-3 text-right">
                              {isEditingThis ? (
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={editingPriceVal}
                                  onChange={(e) => setEditingPriceVal(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") saveInlineEdit(item.id);
                                    if (e.key === "Escape") cancelInlineEdit();
                                  }}
                                  autoFocus
                                  aria-label="Price"
                                  className="w-28 px-2 py-1 text-right text-[13px] font-medium rounded-md bg-white ring-1 ring-inset ring-teal-600/50 focus:outline-none focus:ring-2 focus:ring-teal-600/40 tabular"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => startInlineEdit(item)}
                                  title="Click to edit"
                                  className="px-1.5 py-0.5 -mr-1.5 rounded-md font-semibold text-slate-900 tabular hover:bg-teal-50 hover:text-teal-800 transition"
                                >
                                  {formatAmount(item.fixed_price)}
                                </button>
                              )}
                            </td>

                            <td className="py-2.5 px-3 text-[12.5px] text-slate-500 whitespace-nowrap">
                              {item.date_start || item.date_end ? (
                                <span className="inline-flex items-center gap-1.5 tabular">
                                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                  {item.date_start || "…"} → {item.date_end || "…"}
                                </span>
                              ) : (
                                <span className="text-slate-400">Always</span>
                              )}
                            </td>

                            <td className="py-2.5 pl-3 pr-5">
                              <div className="flex items-center justify-end gap-0.5">
                                {isEditingThis ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => saveInlineEdit(item.id)}
                                      disabled={isSavingInline}
                                      aria-label="Save price"
                                      title="Save (Enter)"
                                      className="p-1.5 rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition"
                                    >
                                      {isSavingInline ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Check className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={cancelInlineEdit}
                                      disabled={isSavingInline}
                                      aria-label="Cancel editing"
                                      title="Cancel (Esc)"
                                      className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 transition"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => startInlineEdit(item)}
                                      aria-label={`Edit price for ${item.product_name}`}
                                      title="Edit"
                                      className="p-1.5 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-teal-700 hover:bg-teal-50 transition"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeleteItemTarget(item)}
                                      aria-label={`Delete rule for ${item.product_name}`}
                                      title="Delete"
                                      className="p-1.5 rounded-md text-slate-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-rose-600 hover:bg-rose-50 transition"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          ) : isLoadingLists || isLoadingDetail || selectedPricelistId ? (
            <div className="p-5 space-y-4" aria-busy="true">
              <span className="block h-6 w-1/3 rounded bg-slate-200/70 animate-pulse" />
              <span className="block h-24 rounded-lg bg-slate-100 animate-pulse" />
              <span className="block h-14 rounded-lg bg-slate-100 animate-pulse" />
              <span className="block h-48 rounded-lg bg-slate-100 animate-pulse" />
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center">
                <Tag className="w-5 h-5" />
              </div>
              <p className="mt-3 text-[14px] font-medium text-slate-800">Pick a price list</p>
              <p className="mt-1 text-[13px] text-slate-500">Its customer and custom rates show up here.</p>
            </div>
          )}
        </section>
      </div>

      {/* MODAL 1: Edit Customer Address & Email */}
      <Dialog
        open={isEditPartnerOpen}
        onClose={() => setIsEditPartnerOpen(false)}
        icon={<Building2 className="w-[18px] h-[18px]" />}
        title="Edit customer address and email"
        description="Changes are saved to the customer's contact in Odoo."
        size="max-w-xl"
        footer={
          <>
            <button type="button" onClick={() => setIsEditPartnerOpen(false)} className={buttonStyles.secondary}>
              Cancel
            </button>
            <button type="submit" form="edit-partner-form" disabled={isSavingPartner} className={buttonStyles.primary}>
              {isSavingPartner ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isSavingPartner ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      >
        <form id="edit-partner-form" onSubmit={handleSavePartner} className="px-6 py-5 space-y-4 min-h-0 overflow-y-auto scroll-quiet">
          <Field label="Customer name">
            <input
              type="text"
              required
              value={partnerFormData.name}
              onChange={(e) => setPartnerFormData({ ...partnerFormData, name: e.target.value })}
              className={fieldCls}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Email">
              <input
                type="email"
                placeholder="accounts@customer.ae"
                value={partnerFormData.email}
                onChange={(e) => setPartnerFormData({ ...partnerFormData, email: e.target.value })}
                className={fieldCls}
              />
            </Field>
            <Field label="Phone">
              <input
                type="tel"
                placeholder="+971 4 599 0000"
                value={partnerFormData.phone}
                onChange={(e) => setPartnerFormData({ ...partnerFormData, phone: e.target.value })}
                className={fieldCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Street">
              <input
                type="text"
                placeholder="Port Saeed, Deira"
                value={partnerFormData.street}
                onChange={(e) => setPartnerFormData({ ...partnerFormData, street: e.target.value })}
                className={fieldCls}
              />
            </Field>
            <Field label="Street line 2">
              <input
                type="text"
                placeholder="Near Clock Tower"
                value={partnerFormData.street2}
                onChange={(e) => setPartnerFormData({ ...partnerFormData, street2: e.target.value })}
                className={fieldCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="City">
              <input
                type="text"
                placeholder="Dubai"
                value={partnerFormData.city}
                onChange={(e) => setPartnerFormData({ ...partnerFormData, city: e.target.value })}
                className={fieldCls}
              />
            </Field>
            <Field label="Postal code">
              <input
                type="text"
                value={partnerFormData.zip}
                onChange={(e) => setPartnerFormData({ ...partnerFormData, zip: e.target.value })}
                className={fieldCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Emirate / state">
              <select
                value={partnerFormData.state_id || ""}
                disabled={!locations || locations.states.length === 0}
                onChange={(e) =>
                  setPartnerFormData({
                    ...partnerFormData,
                    state_id: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className={fieldCls}
              >
                <option value="">
                  {locations && locations.states.length > 0 ? "Select…" : "Couldn't load states from Odoo"}
                </option>
                {locations?.states.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Country">
              <select
                value={partnerFormData.country_id || ""}
                disabled={!locations || locations.countries.length === 0}
                onChange={(e) =>
                  setPartnerFormData({
                    ...partnerFormData,
                    country_id: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className={fieldCls}
              >
                <option value="">
                  {locations && locations.countries.length > 0 ? "Select…" : "Couldn't load countries from Odoo"}
                </option>
                {locations?.countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </form>
      </Dialog>

      {/* MODAL 2: Assign / Link Customer */}
      <Dialog
        open={isLinkPartnerOpen}
        onClose={() => setIsLinkPartnerOpen(false)}
        icon={<UserPlus className="w-[18px] h-[18px]" />}
        title="Assign a customer"
        description="Link an Odoo customer to this price list. Their address and email come with them."
        size="max-w-lg"
        footer={
          <button type="button" onClick={() => setIsLinkPartnerOpen(false)} className={buttonStyles.secondary}>
            Close
          </button>
        }
      >
        <div className="px-6 pt-4 pb-2">
          <SearchInput
            value={customerSearchTerm}
            onChange={setCustomerSearchTerm}
            placeholder="Search customer name, email or city"
            autoFocus
          />
        </div>
        <ul className="px-3 pb-3 max-h-80 min-h-0 overflow-y-auto scroll-quiet">
          {isLoadingCustomers ? (
            <li className="flex items-center justify-center gap-2 py-10 text-[13px] text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
              Loading customers from Odoo…
            </li>
          ) : filteredCustomerOptions.length === 0 ? (
            <li className="py-10 text-center text-[13px] text-slate-500">No customers match your search.</li>
          ) : (
            filteredCustomerOptions.map((cust) => (
              <li key={cust.id}>
                <button
                  type="button"
                  disabled={isLinkingPartner}
                  onClick={() => handleLinkCustomer(cust)}
                  className="group w-full text-left px-3 py-2.5 rounded-lg flex items-center justify-between gap-3 hover:bg-teal-50 disabled:opacity-50 transition"
                >
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-slate-900 truncate">{cust.name}</span>
                    <span className="block text-[12px] text-slate-500 truncate">
                      {[cust.email, cust.city].filter(Boolean).join(" · ") || "No email or city on file"}
                    </span>
                  </span>
                  <span className="text-[12.5px] font-medium text-teal-700 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition shrink-0">
                    Link
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </Dialog>

      {/* MODAL 3: Add Price Rule */}
      <Dialog
        open={isAddRuleOpen}
        onClose={() => setIsAddRuleOpen(false)}
        icon={<Plus className="w-[18px] h-[18px]" />}
        title="Add price rule"
        description={pricelistDetail?.name}
        size="max-w-lg"
        footer={
          <>
            <button type="button" onClick={() => setIsAddRuleOpen(false)} className={buttonStyles.secondary}>
              Cancel
            </button>
            <button type="submit" form="add-rule-form" disabled={isSubmittingRule} className={buttonStyles.primary}>
              {isSubmittingRule ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {isSubmittingRule ? "Adding…" : "Add rule"}
            </button>
          </>
        }
      >
        <form id="add-rule-form" onSubmit={handleAddRule} className="px-6 py-5 space-y-4 min-h-0 overflow-y-auto scroll-quiet">
          <Field label="Product" required hint="Picking a product fills in its standard price.">
            <div className="space-y-2">
              <SearchInput
                value={productSearchTerm}
                onChange={setProductSearchTerm}
                placeholder={`Search ${productOptions.length} products by name or code`}
              />
              <select
                value={newRuleProductTmplId}
                onChange={(e) => handleProductSelectChange(e.target.value)}
                required
                size={6}
                className={fieldCls + " !py-1 scroll-quiet"}
              >
                {filteredProductOptions.map((p) => (
                  <option key={p.id} value={p.product_tmpl_id || p.id} className="py-1 px-1 rounded">
                    {p.default_code ? `[${p.default_code}] ` : ""}
                    {p.name} · {formatAmount(p.list_price)} AED
                  </option>
                ))}
              </select>
            </div>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Price (AED)" required>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                placeholder="85.00"
                value={newRulePrice}
                onChange={(e) => setNewRulePrice(e.target.value)}
                className={fieldCls + " tabular"}
              />
            </Field>
            <Field label="Minimum quantity">
              <input
                type="number"
                step="0.1"
                min="0"
                value={newRuleMinQty}
                onChange={(e) => setNewRuleMinQty(e.target.value)}
                className={fieldCls + " tabular"}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts" hint="Optional">
              <input
                type="date"
                value={newRuleStartDate}
                onChange={(e) => setNewRuleStartDate(e.target.value)}
                className={fieldCls}
              />
            </Field>
            <Field label="Ends" hint="Optional">
              <input
                type="date"
                value={newRuleEndDate}
                min={newRuleStartDate || undefined}
                onChange={(e) => setNewRuleEndDate(e.target.value)}
                className={fieldCls}
              />
            </Field>
          </div>
        </form>
      </Dialog>

      {/* MODAL 4: Create New Price List */}
      <Dialog
        open={isNewListOpen}
        onClose={() => setIsNewListOpen(false)}
        icon={<Tag className="w-[18px] h-[18px]" />}
        title="New price list"
        description="Created directly in Odoo."
        size="max-w-lg"
        footer={
          <>
            <button type="button" onClick={() => setIsNewListOpen(false)} className={buttonStyles.secondary}>
              Cancel
            </button>
            <button type="submit" form="new-list-form" disabled={isCreatingList} className={buttonStyles.primary}>
              {isCreatingList ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {isCreatingList ? "Creating…" : "Create price list"}
            </button>
          </>
        }
      >
        <form id="new-list-form" onSubmit={handleCreatePricelist} className="px-6 py-5 space-y-4 min-h-0 overflow-y-auto scroll-quiet">
          <Field label="Name" required>
            <input
              type="text"
              required
              autoFocus
              placeholder="Grand Millennium Hotel (AED)"
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              className={fieldCls}
            />
          </Field>

          <Field label="Currency" required>
            <select
              value={newListCurrencyId}
              onChange={(e) => setNewListCurrencyId(Number(e.target.value))}
              className={fieldCls}
            >
              {currencyOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.symbol})
                </option>
              ))}
            </select>
          </Field>

          <Field label="Customer" hint="Optional. The price list is assigned to this customer in Odoo.">
            <div className="space-y-2">
              <SearchInput
                value={newListCustomerSearch}
                onChange={setNewListCustomerSearch}
                placeholder="Search customers by name, email or city"
              />
              <select
                value={newListPartnerId}
                onChange={(e) => setNewListPartnerId(e.target.value ? Number(e.target.value) : "")}
                size={5}
                className={fieldCls + " !py-1 scroll-quiet"}
              >
                <option value="" className="py-1 px-1 rounded">No customer for now</option>
                {filteredNewListCustomerOptions.map((c) => (
                  <option key={c.id} value={c.id} className="py-1 px-1 rounded">
                    {[c.name, c.email, c.city].filter(Boolean).join(" · ")}
                  </option>
                ))}
              </select>
            </div>
          </Field>
        </form>
      </Dialog>

      {/* MODAL 5: Rename Price List */}
      <Dialog
        open={isRenameOpen}
        onClose={() => setIsRenameOpen(false)}
        icon={<Edit2 className="w-[18px] h-[18px]" />}
        title="Rename price list"
        size="max-w-md"
        footer={
          <>
            <button type="button" onClick={() => setIsRenameOpen(false)} className={buttonStyles.secondary}>
              Cancel
            </button>
            <button type="submit" form="rename-list-form" className={buttonStyles.primary}>
              Save
            </button>
          </>
        }
      >
        <form id="rename-list-form" onSubmit={handleRenamePricelist} className="px-6 py-5">
          <Field label="Name">
            <input
              type="text"
              required
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className={fieldCls}
            />
          </Field>
        </form>
      </Dialog>

      {/* MODAL 6: Delete Rule Confirmation */}
      <Dialog
        open={Boolean(deleteItemTarget)}
        onClose={() => !isDeletingItem && setDeleteItemTarget(null)}
        icon={<Trash2 className="w-[18px] h-[18px] text-rose-600" />}
        title="Delete this price rule?"
        size="max-w-md"
        footer={
          <>
            <button
              type="button"
              disabled={isDeletingItem}
              onClick={() => setDeleteItemTarget(null)}
              className={buttonStyles.secondary}
            >
              Keep rule
            </button>
            <button type="button" disabled={isDeletingItem} onClick={handleDeleteItem} className={buttonStyles.danger}>
              {isDeletingItem ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              {isDeletingItem ? "Deleting…" : "Delete rule"}
            </button>
          </>
        }
      >
        <p className="px-6 py-5 text-[13.5px] leading-relaxed text-slate-600">
          The custom price for{" "}
          <strong className="font-medium text-slate-900">{deleteItemTarget?.product_name || "this product"}</strong>
          {deleteItemTarget ? (
            <>
              {" "}
              (<span className="tabular">{formatAmount(deleteItemTarget.fixed_price)}</span> AED)
            </>
          ) : null}{" "}
          will be removed from <strong className="font-medium text-slate-900">{pricelistDetail?.name}</strong>. The
          customer falls back to the standard price.
        </p>
      </Dialog>

      {/* MODAL 7: Delete Price List Confirmation */}
      <Dialog
        open={Boolean(deleteListTarget)}
        onClose={() => !isDeletingList && setDeleteListTarget(null)}
        icon={<AlertTriangle className="w-[18px] h-[18px] text-rose-600" />}
        title="Delete this price list?"
        description="This can't be undone."
        size="max-w-md"
        footer={
          <>
            <button
              type="button"
              disabled={isDeletingList}
              onClick={() => setDeleteListTarget(null)}
              className={buttonStyles.secondary}
            >
              Cancel
            </button>
            <button type="button" disabled={isDeletingList} onClick={handleDeletePricelist} className={buttonStyles.danger}>
              {isDeletingList ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              {isDeletingList ? "Deleting…" : "Delete price list"}
            </button>
          </>
        }
      >
        <div className="px-6 py-5 space-y-3 text-[13.5px] leading-relaxed text-slate-600">
          <p>
            <strong className="font-medium text-slate-900">{deleteListTarget?.name}</strong>{" "}
            <span className="font-mono text-[12px] text-slate-400">#{deleteListTarget?.id}</span> will be deleted from
            Odoo, along with:
          </p>
          <ul className="space-y-1.5 rounded-lg bg-rose-50/70 ring-1 ring-inset ring-rose-600/10 px-3.5 py-3 text-rose-900">
            <li className="flex gap-2">
              <span className="mt-[7px] w-1 h-1 rounded-full bg-rose-500 shrink-0" />
              all of its pricing rules
            </li>
            <li className="flex gap-2">
              <span className="mt-[7px] w-1 h-1 rounded-full bg-rose-500 shrink-0" />
              its assignment to any linked customers
            </li>
          </ul>
        </div>
      </Dialog>
    </div>
  );
}

const fieldCls =
  "w-full text-[13px] px-3 py-2 rounded-lg bg-white ring-1 ring-inset ring-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/40 disabled:bg-slate-50 disabled:text-slate-400 transition";

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block mb-1.5 text-[12.5px] font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
      {children}
      {hint && <span className="block mt-1 text-[12px] text-slate-500">{hint}</span>}
    </label>
  );
}

function SearchInput({
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  return (
    <div className="relative">
      <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="search"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full text-[13px] pl-8 pr-3 py-2 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40 transition"
      />
    </div>
  );
}
