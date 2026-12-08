using MediaBrowser.Model.Tasks;

namespace Jellyfin.Plugin.MediaPreview.Users;

/// <summary>
/// Catches users deleted while the plugin was not listening. Deletions while it runs are handled immediately by
/// <see cref="UserDeletedConsumer"/>.
/// </summary>
public sealed class CleanUpDeletedUsersTask : IScheduledTask, IConfigurableScheduledTask
{
    private readonly UserDataCleanup _cleanup;

    public CleanUpDeletedUsersTask(UserDataCleanup cleanup)
    {
        _cleanup = cleanup;
    }

    public string Name => "Clean up settings of deleted users";

    public string Key => "CleanUpMediaPreviewDeletedUserData";

    public string Description => "Removes Media Preview user settings of users that no longer exist.";

    public string Category => "Media Preview";

    public bool IsHidden => false;

    public bool IsEnabled => true;

    public bool IsLogged => true;

    public Task ExecuteAsync(IProgress<double> progress, CancellationToken cancellationToken)
    {
        _cleanup.RemoveDeletedUsers();
        progress.Report(100);
        return Task.CompletedTask;
    }

    public IEnumerable<TaskTriggerInfo> GetDefaultTriggers()
        => [new TaskTriggerInfo { Type = TaskTriggerInfoType.StartupTrigger }];
}
