"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { waitForAuthUser } from "@/lib/auth";
import { PageLoader } from "@/components/shared/Loader";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    void waitForAuthUser().then((user) => {
      if (active) router.replace(user ? "/freight-forward" : "/login");
    });
    return () => {
      active = false;
    };
  }, [router]);

  return <PageLoader />;
}
