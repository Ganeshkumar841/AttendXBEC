# AttendXBEC — Bapatla Engineering College Event Attendance Tracker

Live App: [AttendXBEC](https://attendxtracker.vercel.app/)

**AttendXBEC** (AttendX BEC) is a mobile-first campus event attendance tracking web application built for **Bapatla Engineering College (BEC)** events.

## Key Features
- **Coordinator & Student Portals:** Password-protected event sessions for coordinators and a read-only Student Portal for students to verify attendance.
- **BEC Registration Number Normalization:** Automatic uppercase normalization and typo protection across all 9 BEC branches (`ACS`, `AIT`, `AEC`, `AEE`, `ACM`, `ACB`, `ADS`, `ACE`, `AME`), with confirmation prompts for non-standard entries.
- **Pre-Registration Upload:** Direct `.csv`, `.xlsx`, and `.xls` import from Google Forms with automatic deduplication and review of non-standard entries.
- **Real-Time Sync & Single-Folder Export:** Multi-coordinator live updates via Supabase Realtime and one-click `.zip` download of branch-wise Excel attendance sheets.
