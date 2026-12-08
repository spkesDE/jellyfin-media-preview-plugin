using System.Reflection;
using Jellyfin.Data.Events.Users;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.MediaPreview.Users;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.MediaPreview.Tests;

public sealed class UserDataCleanupTests : IDisposable
{
    private readonly string _directory = Path.Combine(Path.GetTempPath(), "media-preview-tests", Guid.NewGuid().ToString("N"));
    private readonly User _user = new("existing-user", "test-auth", "test-reset");
    private readonly UserPreferenceStore _store;
    private readonly UserManagerStub _userManager;
    private readonly UserDataCleanup _cleanup;

    public UserDataCleanupTests()
    {
        _store = new UserPreferenceStore(Path.Combine(_directory, "user-preferences.json"), NullLogger<UserPreferenceStore>.Instance);
        IUserManager userManager = DispatchProxy.Create<IUserManager, UserManagerStub>();
        _userManager = (UserManagerStub)userManager;
        _userManager.Users = [_user];
        _cleanup = new UserDataCleanup(_store, userManager, NullLogger<UserDataCleanup>.Instance);
    }

    public void Dispose()
    {
        if (Directory.Exists(_directory))
        {
            Directory.Delete(_directory, true);
        }
    }

    [Fact]
    public void DeletedUserEventRemovesOnlyThatUsersSettings()
    {
        User deleted = new("deleted-user", "test-auth", "test-reset");
        StoreSettingsFor(deleted.Id);
        StoreSettingsFor(_user.Id);

        new UserDeletedConsumer(_cleanup).OnEvent(new UserDeletedEventArgs(deleted));

        Assert.DoesNotContain(deleted.Id, _store.GetUserIds());
        Assert.Contains(_user.Id, _store.GetUserIds());
    }

    [Fact]
    public void RemovesSettingsOfUsersThatNoLongerExist()
    {
        Guid deletedUserId = Guid.NewGuid();
        StoreSettingsFor(deletedUserId);
        StoreSettingsFor(_user.Id);

        Assert.Equal(1, _cleanup.RemoveDeletedUsers());

        Assert.Equal([_user.Id], _store.GetUserIds());
    }

    [Fact]
    public void RemovalIsPersisted()
    {
        Guid deletedUserId = Guid.NewGuid();
        StoreSettingsFor(deletedUserId);

        _cleanup.RemoveDeletedUsers();

        UserPreferenceStore reloaded = new(Path.Combine(_directory, "user-preferences.json"), NullLogger<UserPreferenceStore>.Instance);
        Assert.Empty(reloaded.GetUserIds());
    }

    [Fact]
    public void KeepsAllSettingsWhileJellyfinReportsNoUsers()
    {
        _userManager.Users = [];
        StoreSettingsFor(Guid.NewGuid());

        Assert.Equal(0, _cleanup.RemoveDeletedUsers());

        Assert.Single(_store.GetUserIds());
    }

    private void StoreSettingsFor(Guid userId)
        => _store.Set(userId, new UserPreferences { TrailerAudioEnabled = true, TrailerVolumePercent = 40 });

    public class UserManagerStub : DispatchProxy
    {
        public User[] Users { get; set; } = [];

        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
            => targetMethod?.Name switch
            {
                nameof(IUserManager.GetUsers) => Users,
                nameof(IUserManager.GetUserById) => Users.FirstOrDefault(user => args is [Guid id] && user.Id == id),
                _ => null
            };
    }
}
