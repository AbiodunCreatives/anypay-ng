export type Merchant = {
  id: string;
  businessName: string;
  contact: string;
  contactKind: "email" | "phone";
  bankCode?: string;
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
  createdAt: number;
};

/** What the browser may see. The full account number never leaves the server. */
export type PublicMerchant = {
  id: string;
  businessName: string;
  contact: string;
  bank?: { name: string; last4: string; accountName: string };
};

export function toPublicMerchant(m: Merchant): PublicMerchant {
  return {
    id: m.id,
    businessName: m.businessName,
    contact: m.contact,
    bank: m.bankName && m.accountNumber && m.accountName
      ? { name: m.bankName, last4: m.accountNumber.slice(-4), accountName: m.accountName }
      : undefined,
  };
}
