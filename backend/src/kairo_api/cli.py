"""Administrative CLI utilities for Kairo RBAC seeding and secure Owner bootstrap."""

from __future__ import annotations

import argparse
import sys

from kairo_api.db import SessionLocal
from kairo_api.errors import AppError
from kairo_api.services.rbac_service import bootstrap_platform_owner, ensure_rbac_seeded


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="kairo-cli", description="Kairo platform administration CLI")
    subparsers = parser.add_subparsers(dest="command", required=True)

    subparsers.add_parser("seed-rbac", help="Idempotently seed system roles, permissions, and platform settings")

    boot_parser = subparsers.add_subparsers if False else subparsers.add_parser(
        "bootstrap-owner",
        help="Promote an existing verified account to Platform Owner (CLI-only, idempotent)",
    )
    boot_parser.add_argument("--email", required=True, help="Email address of an existing verified active user")
    boot_parser.add_argument(
        "--confirm-production",
        action="store_true",
        help="Required confirmation flag when ENVIRONMENT=production",
    )

    args = parser.parse_args(argv)

    with SessionLocal() as db:
        if args.command == "seed-rbac":
            ensure_rbac_seeded(db, commit=True)
            print("RBAC system roles and permissions seeded successfully.")
            return 0

        if args.command == "bootstrap-owner":
            try:
                user, changed = bootstrap_platform_owner(
                    db,
                    email=args.email,
                    confirm_production=bool(args.confirm_production),
                )
            except AppError as exc:
                print(f"Error [{exc.code}]: {exc.message}", file=sys.stderr)
                return 1
            if changed:
                print(f"Bootstrapped Platform Owner for account {user.email} (id={user.id}).")
            else:
                print(f"Account {user.email} (id={user.id}) is already Platform Owner.")
            return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
