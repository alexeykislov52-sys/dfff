param([string]$To,[string]$Subject,[string]$Body,[string]$Attachment)
$ErrorActionPreference='Stop'
$outlook=New-Object -ComObject Outlook.Application
$mail=$outlook.CreateItem(0)
$mail.To=$To;$mail.Subject=$Subject;$mail.Body=$Body
if(Test-Path $Attachment){$null=$mail.Attachments.Add((Resolve-Path $Attachment).Path)}
# Display first: user must press Send in Outlook. Never silently send from script.
$mail.Display()
Write-Output 'Outlook compose window opened. User must press Send.'
