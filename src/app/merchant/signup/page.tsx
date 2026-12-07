import type { Metadata } from "next";
import { AuthFlow } from "@/components/merchant/AuthFlow";

export const metadata: Metadata = { title: "Create your Rempa account" };
export default function SignUpPage() { return <AuthFlow mode="signup" />; }
