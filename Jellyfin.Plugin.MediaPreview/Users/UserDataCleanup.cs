using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.MediaPreview.Users;

/// <summary>Removes the per-user data Media Preview stores once the Jellyfin user no longer exists.</summary>
public sealed class UserDataCleanup
{
    private readonly UserPreferenceStore _preferenceStore;
    private readonly IUserManager _userManager;
    private readonly ILogger<UserDataCleanup> _logger;

    public UserDataCleanup(UserPreferenceStore preferenceStore, IUserManager userManager, ILogger<UserDataCleanup> logger)
    {
        _preferenceStore = preferenceStore;
        _userManager = userManager;
        _logger = logger;
    }

    internal void RemoveUser(Guid userId)
    {
        if (userId == Guid.Empty)
        {
            return;
        }

        _preferenceStore.Remove(userId);
    }

    /// <summary>Removes stored data of users deleted while the plugin was not listening, e.g. before this cleanup existed.</summary>
    internal int RemoveDeletedUsers()
    {
        // An empty user list means Jellyfin is not ready to answer; removing everything would be destructive.
        if (!_userManager.GetUsers().Any())
        {
            return 0;
        }

        Guid[] deletedUserIds = _preferenceStore.GetUserIds()
            .Where(userId => _userManager.GetUserById(userId) is null)
            .ToArray();
        foreach (Guid userId in deletedUserIds)
        {
            RemoveUser(userId);
        }

        if (deletedUserIds.Length > 0)
        {
            _logger.LogInformation(
                "Media Preview removed stored settings of {UserCount} deleted users.",
                deletedUserIds.Length);
        }

        return deletedUserIds.Length;
    }
}
