#!/usr/bin/env bash
# Adds a private "backups" container to the storage account. Run in Azure Cloud Shell (bash).
# Backups are deleted after 90 days. The upload token can only add files, and lasts one year.
set -euo pipefail
SUB="${SUB:?set SUB to the subscription id}"; ACCOUNT="${ACCOUNT:-marssocietyimages}"; RG="${RG:-tms-image-archive}"
az account set --subscription "$SUB"
AZURE_STORAGE_KEY="$(az storage account keys list -n "$ACCOUNT" -g "$RG" --query '[0].value' -o tsv)"
export AZURE_STORAGE_ACCOUNT="$ACCOUNT" AZURE_STORAGE_KEY   # used here only, never printed
az storage container create -n backups --public-access off -o none

if az storage account management-policy show --account-name "$ACCOUNT" -g "$RG" -o none 2>/dev/null; then
  echo "This account already has a lifecycle policy, so it was left alone. Add a 90 day rule for backups/ by hand."
else
  az storage account management-policy create --account-name "$ACCOUNT" -g "$RG" -o none --policy '{"rules":[{
    "enabled":true,"name":"expire-crew-report-backups","type":"Lifecycle","definition":{
      "filters":{"blobTypes":["blockBlob"],"prefixMatch":["backups/crew_reports/"]},
      "actions":{"baseBlob":{"delete":{"daysAfterModificationGreaterThan":90}}}}}]}'
fi

EXPIRY="$(date -u -d '+365 days' +%Y-%m-%dT%H:%M:%SZ)"
az storage container policy delete -c backups -n nightly -o none 2>/dev/null || true
az storage container policy create -c backups -n nightly --permissions c --expiry "$EXPIRY" -o none
echo "Token expires $EXPIRY. Put these two lines in ~/.crew-backup.env on phobos. Do not paste them into a chat."
echo "BACKUP_ACCOUNT=$ACCOUNT"
echo "BACKUP_SAS=$(az storage container generate-sas -n backups --policy-name nightly --https-only -o tsv)"
