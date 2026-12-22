export async function fileAction(page, name) {
  await page.getByRole("button", { name: "File menu", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}
