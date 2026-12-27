# Retell phone assistant: source of truth

`receptionist.prompt.txt` is the exact prompt text of the live "Fixro Test Receptionist" agent
(snapshot of 2026-12-26, 10,266 characters). It is what both agents should run.

Note: in Retell's editor the tool names show as chips. In this text file the spots where a tool
name should appear look like "call  (" or "use ." The tools are:
availability (book flow step 3), book (step 5), check_address, take_message, transfer_call, end_call.
Do not paste this file over the live prompt by hand, because the chips would be lost. Use the
publish flow below, which keeps the tools attached.

## How updates flow (sandbox first, then Leal)
1. Change `receptionist.prompt.txt` here and commit it.
2. Paste the change into the **Fixro Test Receptionist** agent (the sandbox) and test by chat and by voice.
3. Only after it passes the POC checks (`docs/POC-CHECKS.md`), apply the same change to Leal's agent.
4. Never edit Leal's agent directly. If it is edited in Retell, copy that edit back into this file the same day.

Open items: a script that pushes this file through the Retell API needs RETELL_API_KEY set by Jon
(I never type or read it). Until then steps 2 and 3 are done in the Retell editor.
