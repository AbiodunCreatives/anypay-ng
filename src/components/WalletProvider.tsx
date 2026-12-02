"use client";
import { useMemo } from "react";
import { ConnectionProvider, WalletProvider as BaseWalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";

// Wallet Standard wallets (Phantom, Solflare, Backpack) appear automatically — empty array is correct
const wallets = [] as const;

const RPC_PUBLIC: Record<string, string> = {
  mainnet: "https://api.mainnet-beta.solana.com",
  devnet: "https://api.devnet.solana.com",
  localnet: "http://localhost:8899",
};

export function WalletProvider({ children, cluster }: { children: React.ReactNode; cluster?: string }) {
  const endpoint = useMemo(() => RPC_PUBLIC[cluster ?? "mainnet"] ?? RPC_PUBLIC.mainnet, [cluster]);
  return (
    <ConnectionProvider endpoint={endpoint}>
      <BaseWalletProvider wallets={wallets as never} autoConnect>
        <WalletModalProvider>
          {children}
        </WalletModalProvider>
      </BaseWalletProvider>
    </ConnectionProvider>
  );
}
