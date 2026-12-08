using Jellyfin.Data.Events.Users;
using MediaBrowser.Controller.Events;

namespace Jellyfin.Plugin.MediaPreview.Users;

/// <summary>Drops a deleted user's Media Preview settings as soon as Jellyfin deletes the user.</summary>
public sealed class UserDeletedConsumer : IEventConsumer<UserDeletedEventArgs>
{
    private readonly UserDataCleanup _cleanup;

    public UserDeletedConsumer(UserDataCleanup cleanup)
    {
        _cleanup = cleanup;
    }

    public Task OnEvent(UserDeletedEventArgs eventArgs)
    {
        ArgumentNullException.ThrowIfNull(eventArgs);
        _cleanup.RemoveUser(eventArgs.Argument.Id);
        return Task.CompletedTask;
    }
}
