"""Recovered Data "Upload file": attach a file, upload + process it in the transmission modal."""

from playwright.sync_api import Page, expect
from tests.acceptance.conftest import LiveApp
from tests.acceptance.helpers.clearance import (
    dismiss_transmission_modal_ok,
    expect_transmission_outcome_heading,
)
from tests.acceptance.helpers.mission_detail import (
    dismiss_data_accepted_reload_mission,
    expect_mission_page_status,
    open_mission,
)


def _attach(page: Page, name: str, text: str) -> None:
    page.locator(".recover__upload-input").set_input_files(
        files=[{"name": name, "mimeType": "text/plain", "buffer": text.encode()}]
    )


def test_upload_attaches_then_submits_through_modal(
    page: Page, live_app: LiveApp, login_as
) -> None:
    """Attaching only names the file; Submit uploads, processes, and completes the mission."""
    open_mission(page, live_app.base_url, login_as, "alice", "es-beta")

    # Windows line endings and a trailing newline still match.
    _attach(page, "intel.txt", "COMPLETE es-beta\r\n")
    status = page.locator(".recover__upload-status")
    expect(status).to_be_visible()
    expect(status).to_contain_text("intel.txt")
    expect(page.locator(".recover__upload-btn")).to_have_text("Replace file")
    expect(page.locator("[data-transmission-modal]")).to_be_hidden()

    page.locator("form.recovered-data-form button[type=submit]").click()
    step = page.locator("[data-transmission-step]")
    expect(page.locator("[data-transmission-heading]")).to_have_text("Uploading field data")
    expect(step).to_contain_text("Uploading intel.txt")
    expect(page.locator("[data-transmission-heading]")).to_have_text(
        "Processing field data", timeout=10_000
    )

    expect_transmission_outcome_heading(page, "Data", "Accepted")
    dismiss_data_accepted_reload_mission(page)
    expect_mission_page_status(page, "completed")


def test_wrong_upload_keeps_attachment_and_remove_clears_it(
    page: Page, live_app: LiveApp, login_as
) -> None:
    """A wrong file fails verification, stays attached, and Remove detaches it."""
    open_mission(page, live_app.base_url, login_as, "alice", "es-beta")

    _attach(page, "wrong.txt", "WRONG-DATA")
    page.locator("form.recovered-data-form button[type=submit]").click()
    expect_transmission_outcome_heading(page, "Verification", "Failed")
    dismiss_transmission_modal_ok(page)

    expect_mission_page_status(page, "active")
    expect(page.locator(".recover__upload-status")).to_contain_text("wrong.txt")
    page.locator(".recover__upload-remove").click()
    expect(page.locator(".recover__upload-status")).to_be_hidden()
    expect(page.locator(".recover__upload-btn")).to_have_text("Upload file")


def test_two_megabyte_upload_is_accepted(page: Page, live_app: LiveApp, login_as) -> None:
    """A file of a few MB attaches (the cap is 3 MB)."""
    open_mission(page, live_app.base_url, login_as, "alice", "es-beta")

    _attach(page, "capture.txt", "x" * (2 * 1024 * 1024))
    expect(page.locator(".recover__upload-status")).to_contain_text("capture.txt · 2 MB")
    expect(page.locator(".recover__upload-remove")).to_be_visible()


def test_oversized_upload_is_refused(page: Page, live_app: LiveApp, login_as) -> None:
    """Files over the size cap are refused on attach and never submitted."""
    open_mission(page, live_app.base_url, login_as, "alice", "es-beta")

    _attach(page, "huge.txt", "x" * (3 * 1024 * 1024 + 1))
    expect(page.locator(".recover__upload-status")).to_contain_text("3 MB or smaller")
    expect(page.locator(".recover__upload-remove")).to_be_hidden()
