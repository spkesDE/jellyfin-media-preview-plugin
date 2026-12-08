using Jellyfin.Data.Events.Users;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Events;
using MediaBrowser.Controller.Plugins;
using Jellyfin.Plugin.MediaPreview.Trailers;
using Jellyfin.Plugin.MediaPreview.Users;
using MediaBrowser.Model.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace Jellyfin.Plugin.MediaPreview;

public sealed class PluginServiceRegistrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddSingleton<UnavailableTrailerStore>();
        serviceCollection.AddSingleton<UserPreferenceStore>();
        serviceCollection.AddSingleton<UserDataCleanup>();
        serviceCollection.AddScoped<IEventConsumer<UserDeletedEventArgs>, UserDeletedConsumer>();
        serviceCollection.AddSingleton<IScheduledTask, CleanUpDeletedUsersTask>();
        serviceCollection.AddSingleton<FrontendInjectionAvailabilityService>();
        serviceCollection.AddHostedService<FrontendRegistrationHostedService>();
    }
}
